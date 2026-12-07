// Base fork: real BtcDonationRouter + USDC; the server's flushAndRecord pays out and records.
import { MongoClient } from "mongodb";
import { createPublicClient, http, parseAbi } from "viem";
import { base } from "viem/chains";
import { flushAndRecord, forwarderFor, setCharityOnBase } from "../src/btc";
const RPC = "http://127.0.0.1:8622";
const rpc = (method: string, params: unknown[]) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());
process.env.RPC_8453 = RPC;
process.env.C4C_BTC_ROUTER = "0x1BF41EDfc07A9E73ED61BDA50086C664003297D1";
process.env.C4C_KEEPER_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"; // anvil dev key 1 (fork only)
const KEEPER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const SAFE = "0xf0e09Bc074e36086f40787F8A02F1895F429342A", ROUTER = process.env.C4C_BTC_ROUTER!, USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const CHARITY = "0x1111111111111111111111111111111111111111";
const pc = createPublicClient({ chain: base, transport: http(RPC) });
const erc = parseAbi(["function balanceOf(address) view returns (uint256)"]);
let ok = true; const check = (c: boolean, l: string) => { console.log(`${c ? "PASS" : "FAIL"}  ${l}`); ok &&= c; };

// The Safe grants the keeper CURATOR_ROLE (as it will on mainnet).
await rpc("anvil_impersonateAccount", [SAFE]); await rpc("anvil_setBalance", [SAFE, "0xDE0B6B3A7640000"]);
const curator = (await pc.readContract({ address: ROUTER as any, abi: parseAbi(["function CURATOR_ROLE() view returns (bytes32)"]), functionName: "CURATOR_ROLE" })) as string;
const { encodeFunctionData } = await import("viem");
const tx = await rpc("eth_sendTransaction", [{ from: SAFE, to: ROUTER, data: encodeFunctionData({ abi: parseAbi(["function grantRole(bytes32,address)"]), functionName: "grantRole", args: [curator as any, KEEPER] }) }]);
check(!!tx.result, "Safe grants the keeper CURATOR_ROLE");
check(await forwarderFor(CHARITY) === null, "an unverified charity has no donation address");
await setCharityOnBase(CHARITY, true);
const fwd = await forwarderFor(CHARITY);
check(!!fwd, `approval verifies it on Base: donation address ${fwd}`);

// Gateway delivers 51.679103 USDC to the forwarder (stand-in: copy from a USDC holder).
const WHALE = "0x3304E22DDaa22bCdC5fCa2269b418046aE7b566A";
await rpc("anvil_impersonateAccount", [WHALE]); await rpc("anvil_setBalance", [WHALE, "0xDE0B6B3A7640000"]);
const t2 = await rpc("eth_sendTransaction", [{ from: WHALE, to: USDC, data: encodeFunctionData({ abi: parseAbi(["function transfer(address,uint256)"]), functionName: "transfer", args: [fwd!, 51_679_103n] }) }]);
check(!!t2.result, "USDC delivered to the donation address");

const mongo = await new MongoClient(process.env.MONGO_URI!).connect();
const db = mongo.db(process.env.MONGO_DB ?? "c4c"); const P = `e2e_btc_${Date.now().toString(36)}_`;
try {
  await db.collection(P + "btc_orders").insertOne({ _id: "o1", status: "delivered", charity_application_id: "app1", charity_wallet: CHARITY.toLowerCase(), forwarder: fwd!.toLowerCase(),
    delivered_raw: "51679103", expected_usdc_raw: "51679103", delivered_tx: "0x" + "ee".repeat(32), btc_txid: "ab".repeat(32), sats: 100000, donor_user_id: null, created_at: new Date() } as any);
  const safeBefore = await pc.readContract({ address: USDC as any, abi: erc, functionName: "balanceOf", args: [SAFE as any] });
  const charityBefore = await pc.readContract({ address: USDC as any, abi: erc, functionName: "balanceOf", args: [CHARITY as any] });
  await flushAndRecord(db, P, "o1");
  const toCharity = (await pc.readContract({ address: USDC as any, abi: erc, functionName: "balanceOf", args: [CHARITY as any] })) - charityBefore;
  const fee = (await pc.readContract({ address: USDC as any, abi: erc, functionName: "balanceOf", args: [SAFE as any] })) - safeBefore;
  check(toCharity === 50_387_126n && fee === 1_291_977n, `flush paid the charity ${Number(toCharity) / 1e6} and the treasury ${Number(fee) / 1e6} USDC`);
  const o: any = await db.collection(P + "btc_orders").findOne({ _id: "o1" } as any);
  const d: any = await db.collection(P + "donations").findOne({ source: "btc" });
  check(o.status === "donated" && !!o.flush_tx, "the order is marked donated with the flush transaction");
  check(d && d.amount_raw === "50387126" && d.platform_fee_raw === "1291977" && d.chain_id === 8453 && d.status === "confirmed", "the donation is recorded with its own amount and fee");
  await flushAndRecord(db, P, "o1");
  check((await db.collection(P + "donations").countDocuments({ source: "btc" })) === 1, "running it again records nothing twice");

  // A charity paid in cbBTC: Gateway delivers 97,411 sats of cbBTC (stand-in: copied from Morpho, a large holder).
  const CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", CB_WHALE = "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb";
  await rpc("anvil_impersonateAccount", [CB_WHALE]); await rpc("anvil_setBalance", [CB_WHALE, "0xDE0B6B3A7640000"]);
  const t3 = await rpc("eth_sendTransaction", [{ from: CB_WHALE, to: CBBTC, data: encodeFunctionData({ abi: parseAbi(["function transfer(address,uint256)"]), functionName: "transfer", args: [fwd!, 97_411n] }) }]);
  check(!!t3.result, "cbBTC delivered to the donation address");
  await db.collection(P + "btc_orders").insertOne({ _id: "o2", mode: "relay", payout: "cbbtc", status: "delivered", charity_application_id: "app1", charity_wallet: CHARITY.toLowerCase(), forwarder: fwd!.toLowerCase(),
    delivered_raw: "97411", expected_out_raw: "97411", output_usd: "43.24", delivered_tx: "0x" + "ef".repeat(32), btc_txid: "cd".repeat(32), sats: 100000, btc_received_sats: 100500, donor_user_id: null, created_at: new Date() } as any);
  const cbSafe = await pc.readContract({ address: CBBTC as any, abi: erc, functionName: "balanceOf", args: [SAFE as any] });
  const cbCharity = await pc.readContract({ address: CBBTC as any, abi: erc, functionName: "balanceOf", args: [CHARITY as any] });
  const usdcFwd = await pc.readContract({ address: USDC as any, abi: erc, functionName: "balanceOf", args: [fwd! as any] });
  await flushAndRecord(db, P, "o2");
  const cbTo = (await pc.readContract({ address: CBBTC as any, abi: erc, functionName: "balanceOf", args: [CHARITY as any] })) - cbCharity;
  const cbFee = (await pc.readContract({ address: CBBTC as any, abi: erc, functionName: "balanceOf", args: [SAFE as any] })) - cbSafe;
  check(cbTo === 94_976n && cbFee === 2_435n, `cbBTC flush paid the charity ${cbTo} and the treasury ${cbFee} sats of cbBTC`);
  check(usdcFwd === 0n, "the cbBTC flush touched only cbBTC");
  const d2: any = await db.collection(P + "donations").findOne({ _id: { $ne: d._id }, source: "btc" });
  check(d2 && d2.symbol === "cbBTC" && d2.token_address === CBBTC.toLowerCase() && d2.amount_raw === "94976" && d2.amount === 0.00094976 && d2.usd_value === 42.16 && d2.sats === 100500,
    `the cbBTC donation is recorded in BTC with its dollar value: ${JSON.stringify({ symbol: d2?.symbol, amount: d2?.amount, usd: d2?.usd_value, sats: d2?.sats })}`);
} finally {
  for (const c of await db.listCollections({ name: { $regex: `^${P}` } }, { nameOnly: true }).toArray()) await db.collection(c.name).drop();
  await mongo.close();
}
console.log(ok ? "BTC FORK: ALL PASS" : "BTC FORK: FAILED"); process.exit(ok ? 0 : 1);
