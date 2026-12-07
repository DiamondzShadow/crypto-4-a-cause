// Build the migration's Merkle tree from the classified Polygon snapshot.
//   node build-allocation.mjs [snapshot.json] [out.json]
// Read-only: it writes a file and sends nothing. Needs @openzeppelin/merkle-tree (npm i, or NODE_PATH).
//
// Policy (owner, 2026-12-03): 1:1, leave out the stuck Safe.
//   - left out: the stuck 2-of-2 Safe, and the DODO DPP pools whose admin it owns (it controls their C4C)
//   - wallets, including wallets carrying an EIP-7702 delegation: claim for themselves
//   - every other contract holder: settled by the admin Safe to a recipient the holder names
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");

const STUCK_SAFE = "0xc5cf6533a8ae5714bcd941ee495176da3d74ca8c";
/** DODO DPP pools whose admin contract is owned by the stuck Safe (read on Polygon at the snapshot block). */
const POOLS_OF_STUCK_SAFE = ["0x0b201668eb2fcbffcddc12eec112a1736f620785", "0x958bad29ca4d03faa13a5ff2ca11891be3fef5d2"];

const src = process.argv[2] ?? new URL("./snapshot-polygon-98411706.json", import.meta.url).pathname;
const out = process.argv[3] ?? new URL("./allocation-draft.json", import.meta.url).pathname;
const snap = JSON.parse(readFileSync(src, "utf8"));
const excluded = [], leaves = [];
for (const h of snap.holders) {
  if (h.address === STUCK_SAFE || POOLS_OF_STUCK_SAFE.includes(h.address)) { excluded.push(h); continue; }
  leaves.push([h.address, h.raw, h.kind !== "wallet"]);
}
const sum = (rows, pick) => rows.reduce((t, r) => t + BigInt(pick(r)), 0n);
const total = sum(leaves, (l) => l[1]);
const leftOut = sum(excluded, (h) => h.raw);
if (total + leftOut !== BigInt(snap.totalSupply)) throw new Error("allocation and exclusions don't add up to the old supply");
const tree = StandardMerkleTree.of(leaves, ["address", "uint256", "bool"]);
const claims = {};
for (const [i, [account, amount, redirectable]] of tree.entries()) claims[account] = { amount, redirectable, proof: tree.getProof(i) };
writeFileSync(out, JSON.stringify({
  source: { token: snap.token, chainId: snap.chainId, block: snap.block, totalSupply: snap.totalSupply },
  merkleRoot: tree.root, totalAllocated: total.toString(), leftOut: leftOut.toString(),
  counts: { wallets: leaves.filter((l) => !l[2]).length, contracts: leaves.filter((l) => l[2]).length, excluded: excluded.length },
  totals: { wallets: sum(leaves.filter((l) => !l[2]), (l) => l[1]).toString(), contracts: sum(leaves.filter((l) => l[2]), (l) => l[1]).toString() },
  excluded: excluded.map((h) => ({ address: h.address, amount: h.raw, why: h.address === STUCK_SAFE ? "stuck Safe" : "DODO pool controlled by the stuck Safe" })),
  claims,
}, null, 1));
const fmt = (v) => (Number(BigInt(v) / 10n ** 12n) / 1e6).toLocaleString();
console.log(`root ${tree.root}`);
console.log(`allocated ${fmt(total)} C4C to ${leaves.length} holders; left out ${fmt(leftOut)} C4C (${excluded.length} holders)`);
