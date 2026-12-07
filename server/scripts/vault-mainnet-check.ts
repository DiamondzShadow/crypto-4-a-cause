// Mainnet check of the vault script with a few thousand sats, using Bitcoin Core's own rules through Alchemy's
// testmempoolaccept. Throwaway keys stand in for BOTH the charity and the platform (kept in ~/.c4c-vault-test.env,
// mode 600), so these test coins can always be returned. READ-ONLY unless --execute.
//   bun scripts/vault-mainnet-check.ts address                      -> the test vault address to pay (e.g. 5,000 sats)
//   bun scripts/vault-mainnet-check.ts check <txid>:<vout> <sats> <return-address> [--execute]
//      checks: charity + platform claim is accepted; platform alone is rejected; recovery before a year is rejected.
//      --execute broadcasts the claim, returning the coins (less the network fee) to <return-address>.
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { HDKey } from "@scure/bip32";
import { hex } from "@scure/base";
import * as vc from "../src/vaultCore";
import { btcRpc, feeRate, mempoolAccepts } from "../src/btcRelay";

const FILE = `${homedir()}/.c4c-vault-test.env`;
if (!existsSync(FILE)) {
  writeFileSync(FILE, `VAULT_TEST_CHARITY_SEED=${randomBytes(32).toString("hex")}\nVAULT_TEST_PLATFORM_SEED=${randomBytes(32).toString("hex")}\n`);
  chmodSync(FILE, 0o600);
}
const env = Object.fromEntries(readFileSync(FILE, "utf8").trim().split("\n").map((l) => l.split("=") as [string, string]));
const c = HDKey.fromMasterSeed(hex.decode(env.VAULT_TEST_CHARITY_SEED!)).derive(vc.VAULT_ACCOUNT_PATH);
const p = HDKey.fromMasterSeed(hex.decode(env.VAULT_TEST_PLATFORM_SEED!)).derive(vc.VAULT_ACCOUNT_PATH);
const INDEX = 1;
const keys = vc.vaultKeys(c.publicExtendedKey, p.publicExtendedKey, INDEX);
const script = vc.vaultScript(keys);
const [cmd, coinArg, satsArg, back] = process.argv.slice(2);

if (cmd === "address") {
  console.log(`test vault address: ${vc.vaultAddress(script)}\nwitness script: ${hex.encode(script)}`);
  process.exit(0);
}
if (cmd !== "check" || !coinArg || !satsArg || !back) { console.error("usage: see the header of this file"); process.exit(2); }
if (!process.env.ALCHEMY_API_KEY) { console.error("ALCHEMY_API_KEY is needed (Bitcoin Core RPC through Alchemy)"); process.exit(2); }
const [txid, vout] = coinArg.split(":");
const coin = { txid: txid!, vout: Number(vout), value: Number(satsArg), script };
const rate = await feeRate();
const out = (n: number) => [{ address: back, amount: coin.value - n }];
let ok = true;
const check = (cond: boolean, label: string) => { console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); ok &&= cond; };

// Claim: charity + platform.
const draft = vc.vaultSpend([coin], out(1_000));
const d0 = vc.spendDigest(draft, 0, coin);
const vsize = vc.finalize(vc.vaultSpend([coin], out(1_000)), [vc.claimWitness(vc.signDigest(c.deriveChild(0).deriveChild(INDEX).privateKey!, d0), vc.signDigest(p.deriveChild(0).deriveChild(INDEX).privateKey!, d0), script)]).vsize;
const fee = Math.ceil((vsize + 2) * rate);
const claimTx = vc.vaultSpend([coin], out(fee));
const d = vc.spendDigest(claimTx, 0, coin);
const claim = vc.finalize(claimTx, [vc.claimWitness(vc.signDigest(c.deriveChild(0).deriveChild(INDEX).privateKey!, d), vc.signDigest(p.deriveChild(0).deriveChild(INDEX).privateKey!, d), script)]);
const r1 = (await mempoolAccepts(claim.hex))!;
check(r1.allowed, `charity + platform claim accepted by Bitcoin Core (${r1.reason || "allowed"}), fee ${fee} sats at ${rate} sat/vB`);

// Platform alone.
const t2 = vc.vaultSpend([coin], out(fee));
const d2 = vc.spendDigest(t2, 0, coin);
const sigP = vc.signDigest(p.deriveChild(0).deriveChild(INDEX).privateKey!, d2);
const r2 = (await mempoolAccepts(vc.finalize(t2, [vc.claimWitness(sigP, sigP, script)]).hex))!;
check(!r2.allowed, `platform alone rejected (${r2.reason})`);

// Recovery key before the year is up.
const t3 = vc.vaultSpend([coin], out(fee), true);
const r3 = (await mempoolAccepts(vc.finalize(t3, [vc.recoveryWitness(vc.signDigest(c.deriveChild(1).deriveChild(INDEX).privateKey!, vc.spendDigest(t3, 0, coin)), script)]).hex))!;
check(!r3.allowed && /BIP68/i.test(r3.reason), `charity recovery key alone rejected before a year (${r3.reason})`);

if (ok && process.argv.includes("--execute")) {
  console.log("broadcast:", await btcRpc("sendrawtransaction", [claim.hex]));
} else if (ok) console.log("read-only: add --execute to send the claim and return the coins");
process.exit(ok ? 0 : 1);
