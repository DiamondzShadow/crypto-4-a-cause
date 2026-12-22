// Private gifts: the sealed receipt a donor keeps, and the check a charity runs on it. Everything here runs in the
// browser; the secret never leaves it except in the receipt file the donor downloads.
import { type Chain, eth_getTransactionReceipt, getContract, getRpcClient, parseEventLogs, prepareEvent, readContract } from "thirdweb";
import { encodeAbiParameters, getAddress, isAddress, keccak256 } from "thirdweb/utils";
import { arbitrum } from "thirdweb/chains";
import { thirdwebClient } from "./c4c";
import { CHARITY_CLAIMS, PRIVATE_GIFTS } from "./addresses";

export type Hex = `0x${string}`;

// The receipt check only reads public chain data, so it uses Arbitrum's public RPC: it works for anyone, with no
// wallet, and doesn't depend on the site's thirdweb key.
// (A plain object, not defineChain, which would replace thirdweb's global Arbitrum entry used by the wallet.)
const publicArbitrum: Chain = { ...arbitrum, rpc: "https://arb1.arbitrum.io/rpc" };

export interface PrivateGiftReceipt {
  kind: "c4c-private-gift";
  version: 1;
  chainId: 42161;
  privateGifts: string;
  charityClaims: string;
  charity: string;
  charityName: string;
  /** USDC in base units (6 decimals), as a string. */
  amount: string;
  /** The donor's own note. Only in this file: never on chain. */
  label: string;
  secret: Hex;
  receipt: Hex;
  giftId?: string;
  txHash?: Hex;
  createdAt: string;
}

/** A random 32-byte secret, from the browser's cryptographic random source. */
export const newSecret = (): Hex =>
  `0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")}` as Hex;

/** keccak256(abi.encode(secret, charity, amount, label)): the same as PrivateGifts.receiptFor, computed locally. */
export const receiptHash = (secret: Hex, charity: string, amount: bigint, label: string): Hex =>
  keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "string" }],
    [secret, getAddress(charity), amount, label],
  ));

export function downloadReceipt(r: PrivateGiftReceipt) {
  const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  // An AnomaPay gift's key file has no receipt yet: name it by its date, never by its secret.
  const sealed = /^0x[0-9a-fA-F]{64}$/.test(r.receipt ?? "");
  a.download = sealed ? `c4c-private-gift-${r.receipt.slice(2, 10)}.json` : `c4c-private-gift-key-${r.createdAt.slice(0, 10)}-${Date.now().toString(36)}.json`;
  a.style.display = "none";
  document.body.appendChild(a); // some browsers ignore a click on a link that isn't in the page
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const donated = prepareEvent({
  signature: "event Donated(uint256 indexed id, address indexed donor, address indexed charity, bytes32 ref, uint256 amount, uint256 feeBps)",
});
const STATES = ["none", "waiting", "claimed", "reclaimed"] as const;
export type GiftState = (typeof STATES)[number];

export type CheckResult =
  | { ok: true; giftId: bigint; charity: string; amount: bigint; state: GiftState; createdAt: Date }
  | { ok: false; reason: string };

/** Reads a receipt file and checks it against the chain: the hash matches its own contents, and the gift it names was
 *  made through PrivateGifts to that charity, for that amount, carrying that receipt. */
export async function checkReceipt(text: string): Promise<CheckResult> {
  let r: PrivateGiftReceipt;
  try {
    r = JSON.parse(text);
  } catch {
    return { ok: false, reason: "That isn't a receipt file." };
  }
  if (r?.kind === "c4c-private-gift" && (r as { via?: string }).via === "anomapay") {
    return { ok: false, reason: "This is the key file of an AnomaPay gift, not a receipt. Ask the donor for the paid receipt." };
  }
  if (r?.kind !== "c4c-private-gift" || !/^0x[0-9a-fA-F]{64}$/.test(r.secret ?? "") || !isAddress(r.charity ?? "") || !/^\d+$/.test(r.amount ?? "") || (r.label != null && typeof r.label !== "string")) {
    return { ok: false, reason: "That isn't a Crypto 4 A Cause private-gift receipt." };
  }
  const amount = BigInt(r.amount);
  const hash = receiptHash(r.secret, r.charity, amount, r.label ?? "");
  if (hash.toLowerCase() !== (r.receipt ?? "").toLowerCase()) return { ok: false, reason: "The receipt doesn't match its own contents: it was changed." };
  if (!r.txHash || !/^0x[0-9a-fA-F]{64}$/.test(r.txHash)) return { ok: false, reason: "This receipt was sealed but never paid: it names no transaction." };

  const rpc = getRpcClient({ client: thirdwebClient, chain: publicArbitrum });
  const tx = await eth_getTransactionReceipt(rpc, { hash: r.txHash }).catch(() => null);
  if (!tx || tx.status !== "success") return { ok: false, reason: "The gift's transaction isn't on Arbitrum." };
  const logs = parseEventLogs({ events: [donated], logs: tx.logs.filter((l) => l.address.toLowerCase() === CHARITY_CLAIMS.toLowerCase()) });
  const gift = logs.find((l) => l.args.ref.toLowerCase() === hash.toLowerCase());
  if (!gift) return { ok: false, reason: "That transaction holds no gift with this receipt." };
  if (gift.args.donor.toLowerCase() !== PRIVATE_GIFTS.toLowerCase()) return { ok: false, reason: "That gift wasn't made privately." };
  if (gift.args.charity.toLowerCase() !== r.charity.toLowerCase() || gift.args.amount !== amount) {
    return { ok: false, reason: "The gift on chain is for a different charity or amount than the receipt says." };
  }
  const [, createdAt, , state] = await readContract({
    contract: getContract({ client: thirdwebClient, chain: publicArbitrum, address: CHARITY_CLAIMS }),
    method: "function gifts(uint256) view returns (address donor, uint64 createdAt, uint16 feeBps, uint8 state, address charity, uint96 amount)",
    params: [gift.args.id],
  });
  return { ok: true, giftId: gift.args.id, charity: gift.args.charity, amount, state: STATES[state] ?? "none", createdAt: new Date(Number(createdAt) * 1000) };
}
