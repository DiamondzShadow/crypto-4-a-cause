// End-to-end check of USDC claims against a local Arbitrum One fork (anvil), with nothing sent to the real chain:
// deploy CharityClaims, give real (forked) USDC, sign the claim the way the site does (claimTypedData), and submit it
// with the server's own keeper code (submitSignedClaim).
//   anvil --fork-url <arbitrum rpc> --port 8547 &   then:   ARB_FORK=http://127.0.0.1:8547 bun scripts/claims-fork-check.ts
import { readFileSync } from "node:fs";
import { createPublicClient, createTestClient, createWalletClient, http, keccak256, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum } from "viem/chains";
import { claimTypedData } from "../src/claimTypedData";

const FORK = process.env.ARB_FORK ?? "http://127.0.0.1:8547";
if (!FORK.startsWith("http://127.0.0.1")) throw new Error("ARB_FORK must be a local anvil fork");
process.env.RPC_42161 = FORK;
const { submitSignedClaim, claimTerms } = await import("../src/claims");

const USDC: Address = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
const SAFE: Address = "0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363";
const LOCK: Address = "0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8";
const SANCTIONS: Address = "0x40C57923924B5c5c5455c48D93317139ADDaC8fb";
// anvil's default funded accounts (well-known test keys; fork-only)
const deployer = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const donor = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const charity = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
const keeper = "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6" as Hex;
process.env.C4C_KEEPER_KEY = keeper;

const chain = { ...arbitrum, rpcUrls: { default: { http: [FORK] } } };
const pub = createPublicClient({ chain, transport: http(FORK) });
const test = createTestClient({ chain, mode: "anvil", transport: http(FORK) });
const wallet = (account: any) => createWalletClient({ account, chain, transport: http(FORK) });

let passed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (!ok) throw new Error(`FAILED: ${name}\n${JSON.stringify(detail, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2)}`);
  passed++;
  console.log(`  ok  ${name}`);
};

// Deploy CharityClaims from the forge build.
const art = JSON.parse(readFileSync(new URL("../../contracts/out/CharityClaims.sol/CharityClaims.json", import.meta.url), "utf8"));
const hash = await wallet(deployer).deployContract({
  abi: art.abi, bytecode: art.bytecode.object,
  args: [USDC, LOCK, SAFE, SAFE, 250n, 200n, 1_000_000n * 10n ** 18n, SANCTIONS],
});
const claims = (await pub.waitForTransactionReceipt({ hash })).contractAddress as Address;
process.env.C4C_CHARITY_CLAIMS = claims.toLowerCase();
check("CharityClaims deployed on the fork", !!claims);

// Give the donor 100 USDC by writing its balance (FiatToken v2.2 keeps balances at slot 9).
const balSlot = keccak256(`0x${donor.address.slice(2).toLowerCase().padStart(64, "0")}${(9).toString(16).padStart(64, "0")}` as Hex);
await test.setStorageAt({ address: USDC, index: balSlot, value: `0x${(100_000000n).toString(16).padStart(64, "0")}` as Hex });
const erc20 = parseAbi(["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
check("the donor holds 100 USDC on the fork", (await pub.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [donor.address] })) === 100_000000n);

const cabi = parseAbi(["function donate(address charity, uint256 amount, bytes32 ref) returns (uint256)"]);
await pub.waitForTransactionReceipt({ hash: await wallet(donor).writeContract({ address: USDC, abi: erc20, functionName: "approve", args: [claims, 100_000000n] }) });
await pub.waitForTransactionReceipt({ hash: await wallet(donor).writeContract({ address: claims, abi: cabi, functionName: "donate", args: [charity.address, 100_000000n, `0x${"00".repeat(32)}`] }) });
check("the gift waits in CharityClaims", (await pub.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [claims] })) === 100_000000n);

const terms = await claimTerms(charity.address);
check("terms: 2.5% fee, 2% with 1M locked, no discount without a lock", terms.fee_bps === 250 && terms.discount_fee_bps === 200 && !terms.has_discount, terms);

const safeBefore = await pub.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [SAFE] });
const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
const td = claimTypedData({ chainId: 42161, contract: claims, charity: charity.address, ids: [1n], to: charity.address, nonce: BigInt(terms.nonce), deadline }, keccak256);
const signature = await charity.signTypedData(td);

// A signature pointing somewhere else is refused by the simulation, so the keeper pays nothing.
const keeperAddr = privateKeyToAccount(keeper).address;
const keeperEthBefore = await pub.getBalance({ address: keeperAddr });
let refused = false;
try { await submitSignedClaim(charity.address, [1n], donor.address, deadline, signature); } catch { refused = true; }
check("a claim redirected to another wallet is refused before sending", refused && (await pub.getBalance({ address: keeperAddr })) === keeperEthBefore);

const r = await submitSignedClaim(charity.address, [1n], charity.address, deadline, signature);
check("the keeper submits the charity's signed claim", /^0x[0-9a-f]{64}$/.test(r.tx_hash) && r.to_charity_raw === "97500000" && r.fee_raw === "2500000", r);
check("the charity received 97.50 USDC", (await pub.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [charity.address] })) === 97_500000n);
check("the Safe received the 2.50 USDC fee", (await pub.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [SAFE] })) - safeBefore === 2_500000n);
check("the keeper paid the gas, not the charity", (await pub.getBalance({ address: keeperAddr })) < keeperEthBefore);

console.log(`\n${passed} fork checks passed`);
