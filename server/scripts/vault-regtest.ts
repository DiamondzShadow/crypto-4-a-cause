// Proves the vault script against Bitcoin Core's own rules on a local regtest node (no real coins):
//   1. a vault address can be paid;
//   2. charity + platform together can spend it (the claim);
//   3. the platform alone can't, and the charity's recovery key alone can't before 52,560 blocks;
//   4. the recovery key alone can once the coin is 52,560 blocks deep (and not one block earlier).
// Needs bitcoind -regtest with RPC at 127.0.0.1:18443 (user t / password t) and a loaded wallet "w". Talks only to
// that local node. Resumable: the one-year coin is reused across runs, so the year need not be mined twice.
//   bun scripts/vault-regtest.ts
import { HDKey } from "@scure/bip32";
import { hex } from "@scure/base";
import * as btc from "@scure/btc-signer";
import * as vc from "../src/vaultCore";

const RPC = process.env.REGTEST_RPC ?? "http://127.0.0.1:18443/wallet/w";
const AUTH = "Basic " + btoa(process.env.REGTEST_AUTH ?? "t:t");
async function rpc(method: string, params: unknown[] = []) {
  const r = await fetch(RPC, { method: "POST", headers: { authorization: AUTH, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "1.0", id: 1, method, params }) });
  const j: any = await r.json();
  if (j.error) throw Object.assign(new Error(`${method}: ${j.error.message}`), { rpc: j.error });
  return j.result;
}
let ok = true;
const check = (c: boolean, label: string) => { console.log(`${c ? "PASS" : "FAIL"}  ${label}`); ok &&= c; };

// Regtest addresses use the bcrt prefix; the script itself is the same on every network.
const REG = { ...btc.NETWORK, bech32: "bcrt" };
const wshHash = (script: Uint8Array) => (btc.OutScript.decode(vc.vaultOutScript(script)) as any).hash as Uint8Array;
const regAddress = (script: Uint8Array) => btc.Address(REG).encode({ type: "wsh", hash: wshHash(script) });

const cAcct = HDKey.fromMasterSeed(new Uint8Array(32).fill(31)).derive(vc.VAULT_ACCOUNT_PATH);
const pAcct = HDKey.fromMasterSeed(new Uint8Array(32).fill(32)).derive(vc.VAULT_ACCOUNT_PATH);
const scriptAt = (index: number) => vc.vaultScript(vc.vaultKeys(cAcct.publicExtendedKey, pAcct.publicExtendedKey, index));

// Blocks are mined to an address outside the wallet (the generator point's P2WPKH): a wallet that tracks every
// coinbase makes mining many times slower.
const OUTSIDE = "bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080";
// Each batch first moves the node's test clock (setmocktime) past the tip's timestamp: tens of thousands of fast
// blocks would otherwise run more than 2 hours ahead of the clock, which Bitcoin Core refuses.
const mine = async (n: number) => {
  for (let left = n; left > 0; left -= 1000) {
    const tipTime = (await rpc("getblockheader", [await rpc("getbestblockhash")])).time as number;
    await rpc("setmocktime", [Math.max(tipTime + 2_000, Math.floor(Date.now() / 1000))]);
    await rpc("generatetoaddress", [Math.min(1000, left), OUTSIDE]);
  }
};

type Coin = { txid: string; vout: number; value: number; script: Uint8Array; index: number; height: number };

/** A confirmed vault coin at `index`: reused from an earlier run when asked, otherwise newly paid. */
async function coinAt(index: number, reuse: boolean): Promise<Coin> {
  const script = scriptAt(index);
  if (reuse) {
    const scan = await rpc("scantxoutset", ["start", [`addr(${regAddress(script)})`]]);
    const u = scan?.unspents?.[0];
    if (u) {
      console.log(`reusing the vault coin at index ${index}, confirmed in block ${u.height}`);
      return { txid: u.txid, vout: u.vout, value: Math.round(u.amount * 1e8), script, index, height: u.height };
    }
  }
  const txid = await rpc("sendtoaddress", [regAddress(script), 0.001]);
  const tx = await rpc("getrawtransaction", [txid, true]);
  const vout = tx.vout.findIndex((o: any) => o.scriptPubKey.hex === hex.encode(vc.vaultOutScript(script)));
  await mine(1);
  return { txid, vout, value: 100_000, script, index, height: await rpc("getblockcount") };
}
async function accepted(txHex: string) {
  const [r] = await rpc("testmempoolaccept", [[txHex]]);
  return { allowed: r.allowed === true, reason: String(r["reject-reason"] ?? "") };
}
/** One output back to the node's wallet. */
async function walletOut(amount: number) {
  return { script: btc.OutScript.encode(btc.Address(REG).decode(await rpc("getnewaddress", ["", "bech32"]))), amount: BigInt(amount) };
}
function spendTx(coin: Coin, out: { script: Uint8Array; amount: bigint }, recovery: boolean) {
  const tx = new btc.Transaction({ version: 2, allowUnknownInputs: true, allowUnknownOutputs: true });
  tx.addInput({ txid: coin.txid, index: coin.vout, witnessUtxo: { script: vc.vaultOutScript(coin.script), amount: BigInt(coin.value) }, witnessScript: coin.script, sequence: recovery ? vc.VAULT_CSV_BLOCKS : 0xfffffffd });
  tx.addOutput(out);
  return tx;
}
const charityKey = (coin: Coin) => cAcct.deriveChild(0).deriveChild(coin.index).privateKey!;
const platformKey = (coin: Coin) => pAcct.deriveChild(0).deriveChild(coin.index).privateKey!;
const recoveryKey = (coin: Coin) => cAcct.deriveChild(1).deriveChild(coin.index).privateKey!;
async function recoverHex(coin: Coin) {
  const tx = spendTx(coin, await walletOut(98_000), true);
  return vc.finalize(tx, [vc.recoveryWitness(vc.signDigest(recoveryKey(coin), vc.spendDigest(tx, 0, coin)), coin.script)]).hex;
}

// Spendable coins for the wallet (a coinbase needs 100 confirmations).
if ((await rpc("getbalance")) < 1) await rpc("generatetoaddress", [101, await rpc("getnewaddress")]);
// Fresh coin for the claim checks (a new index each run); the one-year coin is index 2, reused across runs.
const fresh = await coinAt(100 + ((await rpc("getblockcount")) % 100_000), false);
const year = await coinAt(Number(process.env.YEAR_INDEX ?? 2), true);
check(true, "vault addresses paid and confirmed");

// Platform alone: its signature in both 2-of-2 slots must fail.
{
  const tx = spendTx(fresh, await walletOut(98_000), false);
  const sigP = vc.signDigest(platformKey(fresh), vc.spendDigest(tx, 0, fresh));
  const r = await accepted(vc.finalize(tx, [vc.claimWitness(sigP, sigP, fresh.script)]).hex);
  check(!r.allowed, `the platform alone can't move vault coins (${r.reason})`);
}
// Charity's recovery key on a new gift: too early.
{
  const r = await accepted(await recoverHex(fresh));
  check(!r.allowed && /non-BIP68-final/.test(r.reason), `the charity alone can't move a new gift yet (${r.reason})`);
}
// Claim: charity + platform.
{
  const tx = spendTx(fresh, await walletOut(98_000), false);
  const d = vc.spendDigest(tx, 0, fresh);
  const done = vc.finalize(tx, [vc.claimWitness(vc.signDigest(charityKey(fresh), d), vc.signDigest(platformKey(fresh), d), fresh.script)]);
  const r = await accepted(done.hex);
  check(r.allowed, `charity + platform can claim (${r.reason || "accepted"})`);
  if (r.allowed) { await rpc("sendrawtransaction", [done.hex]); await mine(1); }
}
// The year coin: one block before it can be moved alone, then at the year.
const tip: number = await rpc("getblockcount");
const target = year.height + vc.VAULT_CSV_BLOCKS - 2; // the mempool accepts it once tip >= height + 52,559
if (tip < target) { console.log(`mining ${target - tip} blocks (to block ${target})...`); await mine(target - tip); }
if ((await rpc("getblockcount")) === target) {
  const r = await accepted(await recoverHex(year));
  check(!r.allowed && /non-BIP68-final/.test(r.reason), `one block before the year: still locked (${r.reason})`);
  await mine(1);
}
{
  const r = await accepted(await recoverHex(year));
  check(r.allowed, `after ${vc.VAULT_CSV_BLOCKS} blocks the charity alone can move it (${r.reason || "accepted"})`);
}
console.log(ok ? "VAULT REGTEST: ALL PASS" : "VAULT REGTEST: FAILED");
process.exit(ok ? 0 : 1);
