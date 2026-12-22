// Giving from AnomaPay. The donor sends USDC privately from their AnomaPay account to a one-time AnomaPay account made
// for this gift; this page then spends it, in one transaction, into PrivateGifts through AnomaPay's GenericCallForwarder:
// the USDC leaves the shielded pool to the forwarder, which approves PrivateGifts and calls give(charity, amount,
// receipt). On chain the donor of record is PrivateGifts and the payer is AnomaPay's shared forwarder: no donor wallet.
//
// The one-time account has its own random key, kept in the gift's key file and never in the paid receipt (which the
// donor may show a charity). Everything runs in the browser. What AnomaPay's services
// learn (from their docs): the indexer gets this account's discovery key, so it can tell which notes are the account's
// but can't read or spend them; the backend sees the content of the transfer it proves (amount, charity, receipt hash),
// and can't change it, since the account's key signs it.
//
// Services and flow from the AnomaPay SDK's own example (anoma/anoma-app-sdk, examples/balance, SDK 2.0.1).
import {
  appendGenericCallLeg,
  attachNullifiers,
  createUserKeyringFromIkm,
  decodePayAddress,
  deserializeResourcesPayload,
  getPayAddressFromKeyring,
  getUserPublicKeysFromKeyring,
  initSdk,
  isAllowedToken,
  isValidPayAddress,
  NullifierKey,
  ParametersDraftResolver,
  PayloadBuilder,
  pickNonEphemeralResources,
  TransferBuilder,
  type AppResource,
  type EncryptedResource,
  type FeeResponse,
  type Parameters,
  type Receiver,
  type SupportedChainConfig,
  type TokenRegistry,
  type UserKeyring,
} from "@anomaorg/anoma-app-sdk";
import { bigIntReplacer, fromHex, normalizeHex, toHex } from "@anomaorg/anoma-app-sdk/primitives";
import { encodeFunctionData, getAddress, type Address, type Hex } from "viem";
import { PRIVATE_GIFTS } from "./addresses";

const BACKEND = "https://pay.v2.prod.heliax.app";
const INDEXER = "https://galileo.v2.prod.heliax.app";
/** Arbitrum One's native USDC: the token CharityClaims holds. */
export const ARB_USDC: Address = "0xaf88d065e77c8cc2239327c5edb3a432268e5831";
const ARBITRUM_CHAIN_ID = 42161;
/** Domain separation for the one-time account's key material. */
const ACCOUNT_SALT = "c4c-private-gift:anomapay-account:v1";
/** AnomaPay's Arbitrum contracts, pinned: a configuration naming others is refused, so a bad or tampered answer from
 *  the configuration endpoint can't send the gift anywhere else. Checked on chain 12-22 (both forwarders report this
 *  protocol adapter). */
const PINNED = {
  protocolAdapterAddress: "0xA9aA67D47688DAD3617F769f35565e1d57460Dd7",
  forwarderAddress: "0xbb8271de03007c0d117c9380d9705a2f087b1fe2",
  genericCallForwarderAddress: "0x3d1b38a35233f5ea0f5a5d52784d9aba7559b18c",
} as const;

export type AnomaChain = SupportedChainConfig & { usdc: TokenRegistry };

class ResponseError extends Error {
  constructor(readonly status: number, url: string, body: string) {
    super(`${new URL(url).pathname} failed (${status}): ${body.slice(0, 200)}`);
  }
}

/** AnomaPay answers 451 where it doesn't offer its service. */
export class RegionUnavailable extends Error {
  constructor() {
    super("AnomaPay isn't available where you are, so this page can't give from AnomaPay here. You can give from a wallet instead.");
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (res.status === 451) throw new RegionUnavailable();
  if (!res.ok) throw new ResponseError(res.status, url, await res.text());
  return (await res.json()) as T;
}
const post = <T,>(url: string, body: unknown) =>
  request<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body, bigIntReplacer) });

let ready: Promise<void> | null = null;
/** Loads the SDK's wasm once. */
export const loadSdk = () => (ready ??= Promise.resolve(initSdk()).then(() => undefined));

type NetworkConfiguration = Omit<SupportedChainConfig, "network" | "tokens" | "feePublicKeys"> & {
  chain: string;
  tokens: Omit<TokenRegistry, "network">[];
  feeAuthorityPk: string;
  feeDiscoveryPk: string;
  feeEncryptionPk: string;
  feeNullifierKeyCommitment: string;
};

/** AnomaPay's live Arbitrum configuration, with its USDC entry. Fails if Arbitrum or USDC is off. */
export async function getArbitrum(): Promise<AnomaChain> {
  const { configurations } = await request<{ configurations: NetworkConfiguration[] }>(`${BACKEND}/configuration/all`);
  const c = configurations.find((x) => x.chain === "arbitrum" && x.enabled);
  if (!c || Number(c.chainId) !== ARBITRUM_CHAIN_ID) throw new Error("AnomaPay isn't taking Arbitrum payments right now.");
  if (!c.genericCallForwarderAddress || !c.genericCallLogicVerifyingKey) throw new Error("AnomaPay's contract-call service is off on Arbitrum.");
  for (const [k, v] of Object.entries(PINNED)) {
    if (String((c as Record<string, unknown>)[k] ?? "").toLowerCase() !== v.toLowerCase()) {
      throw new Error("AnomaPay's Arbitrum contracts changed since this page was built. Gifts from AnomaPay are paused until we check them.");
    }
  }
  const chain: SupportedChainConfig = {
    ...c,
    network: c.chain,
    tokens: c.tokens.map((t) => ({ ...t, network: c.chain })),
    feePublicKeys: {
      authorityPublicKey: fromHex(`0x${c.feeAuthorityPk}`),
      discoveryPublicKey: fromHex(`0x${c.feeDiscoveryPk}`),
      encryptionPublicKey: fromHex(`0x${c.feeEncryptionPk}`),
      nullifierKeyCommitment: fromHex(`0x${c.feeNullifierKeyCommitment}`),
    },
  } as SupportedChainConfig;
  const usdc = chain.tokens.find((t) => t.address.toLowerCase() === ARB_USDC.toLowerCase());
  if (!usdc || usdc.decimals !== 6) throw new Error("AnomaPay doesn't list Arbitrum USDC right now.");
  return { ...chain, usdc };
}

/** The gift's one-time AnomaPay account, from its own random 32-byte key (not the receipt secret). */
export function giftAccount(accountKey: Hex): { keyring: UserKeyring; payAddress: string } {
  const keyring = createUserKeyringFromIkm(fromHex(accountKey) as Uint8Array<ArrayBuffer>, ACCOUNT_SALT);
  return { keyring, payAddress: getPayAddressFromKeyring(keyring) };
}

/** The account's unspent Arbitrum USDC notes and their total. The first call registers the account with the indexer
 *  (it answers 401 for keys it doesn't scan yet), and a new account's first read can come back empty for a while. */
export async function readUsdc(keyring: UserKeyring, chain: AnomaChain): Promise<{ resources: AppResource[]; total: bigint }> {
  const key = { privateKey: toHex(keyring.discoveryKeyPair.privateKey), publicKey: toHex(keyring.discoveryKeyPair.publicKey) };
  type Tags = { resources: { chain: number; resources: { resource_payload: { blob: string }; transaction_hash: string; transaction_timestamp: number }[] }[] };
  const tags = () => request<Tags>(`${INDEXER}/tags`, { headers: { "x-discovery-key": key.privateKey } });
  const { resources: groups } = await tags().catch(async (e: unknown) => {
    if (!(e instanceof ResponseError) || e.status !== 401) throw e;
    await post(`${INDEXER}/add_key`, { public_key: key.publicKey, secret_key: key.privateKey });
    return tags();
  });
  const encrypted: EncryptedResource[] = groups.flatMap((g) =>
    g.resources.map((r) => ({
      payload: `0x${normalizeHex(r.resource_payload.blob)}` as const,
      transactionHash: r.transaction_hash,
      transactionTimestamp: r.transaction_timestamp,
      chainId: g.chain,
    })),
  );
  const decrypted = await deserializeResourcesPayload(keyring.encryptionKeyPair.privateKey, encrypted);
  const owned = attachNullifiers(pickNonEphemeralResources(decrypted), new NullifierKey(keyring.nullifierKeyPair.nk));
  const spent = owned.length
    ? new Set(
        (await post<{ nullifiers: { tag: string }[] }[]>(`${INDEXER}/nullifying-transactions`, { nullifiers: owned.map((r) => r.nullifierHex) }))
          .flatMap((c) => c.nullifiers.map((n) => normalizeHex(n.tag))),
      )
    : new Set<string>();
  const resources: AppResource[] = owned.flatMap((r): AppResource[] => {
    if (r.chainId !== chain.chainId || spent.has(r.nullifierHex)) return [];
    if (r.erc20TokenAddress.toLowerCase() !== chain.usdc.address.toLowerCase()) return [];
    if (!isAllowedToken(chain.tokens, chain.network, r.erc20TokenAddress)) return [];
    return [{ ...r.encoded, chainId: r.chainId, network: chain.network, erc20TokenAddress: r.erc20TokenAddress, forwarder: r.forwarder }];
  });
  const total = resources.reduce((s, r) => s + BigInt(r.quantity), 0n);
  return { resources, total };
}

const ERC20_APPROVE = [{ type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] }] as const;
const GIVE = [{ type: "function", name: "give", stateMutability: "nonpayable", inputs: [{ name: "charity", type: "address" }, { name: "amount", type: "uint256" }, { name: "receipt", type: "bytes32" }], outputs: [{ type: "uint256" }] }] as const;

/** The two calls AnomaPay's GenericCallForwarder runs once it holds `amount` USDC: approve exactly that much to
 *  PrivateGifts, then give it. PrivateGifts pulls exactly `amount`, so no allowance is left behind. */
export function giftCalls(chain: AnomaChain, charity: Address, amount: bigint, receipt: Hex) {
  return [
    { to: getAddress(chain.usdc.address), value: 0n, data: encodeFunctionData({ abi: ERC20_APPROVE, functionName: "approve", args: [getAddress(PRIVATE_GIFTS), amount] }) },
    { to: getAddress(PRIVATE_GIFTS), value: 0n, data: encodeFunctionData({ abi: GIVE, functionName: "give", args: [getAddress(charity), amount, receipt] }) },
  ];
}

/** The SDK encodes resources in camelCase, the backend reads snake_case (from the SDK example). */
function toBackend({ resources }: Parameters) {
  const fmt = <T extends { resource: object }>(item: T) => ({
    ...item,
    resource: Object.fromEntries(Object.entries(item.resource).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v])),
  });
  return { resources: resources.map((r) => ("consumed" in r ? { consumed: fmt(r.consumed) } : { created: fmt(r.created) })) };
}

async function estimateFee(chain: AnomaChain, p: Parameters): Promise<bigint> {
  const { baseFee, percentageFee } = await post<FeeResponse>(`${BACKEND}/transactions/${chain.network}/estimate-fee`, { feeToken: chain.usdc.address, transaction: toBackend(p) });
  const [base, pct] = [BigInt(baseFee), BigInt(percentageFee)];
  return base > pct ? base : pct;
}

export class FeeChanged extends Error {
  constructor(readonly fee: bigint) {
    super("AnomaPay's fee went up since it was shown. Nothing was sent: check the new fee and try again.");
  }
}
export class TxFailed extends Error {}

type Leg = { receivers: Receiver[]; calls?: ReturnType<typeof giftCalls> };

async function buildPayload(keyring: UserKeyring, chain: AnomaChain, resources: AppResource[], leg: Leg): Promise<Parameters> {
  const builder = await TransferBuilder.init(chain.transferLogicVerifyingKey);
  const resolver = new ParametersDraftResolver(builder, getUserPublicKeysFromKeyring(keyring), keyring.nullifierKeyPair.nk, chain);
  for (const r of leg.receivers) resolver.addReceiver(r);
  let resolved = resolver.build(resources);
  if (leg.calls) resolved = appendGenericCallLeg(resolved, { chain, calls: leg.calls });
  return new PayloadBuilder(resolved).withAuthorization(keyring.authorityKeyPair.privateKey).build();
}

/** Spends the whole balance: `total` = what reaches the destination + AnomaPay's fee. The fee depends on the
 *  transaction, which depends on the amount, so it is estimated until it stops changing. */
async function spendAll(
  keyring: UserKeyring,
  chain: AnomaChain,
  resources: AppResource[],
  total: bigint,
  legFor: (amount: bigint) => Leg,
  maxFee?: bigint,
): Promise<{ payload: Parameters; amount: bigint; fee: bigint }> {
  const feeReceiver = (fee: bigint): Receiver => ({ type: "AnomaAddress", userPublicKeys: chain.feePublicKeys, quantity: fee, token: chain.usdc });
  const make = (fee: bigint) => {
    const amount = total - fee;
    if (amount <= 0n) throw new Error("The balance doesn't cover AnomaPay's fee.");
    const leg = legFor(amount);
    return { amount, leg: { ...leg, receivers: fee > 0n ? [...leg.receivers, feeReceiver(fee)] : leg.receivers } };
  };
  let fee = 0n;
  for (let i = 0; i < 5; i++) {
    const { leg } = make(fee);
    const next = await estimateFee(chain, await buildPayload(keyring, chain, resources, leg));
    if (next <= fee) break; // a lower estimate is fine to overpay: the backend only rejects a fee below its margin
    fee = next;
  }
  // The donor agreed to the fee they were shown: a higher one now stops before anything is sent.
  if (maxFee !== undefined && fee > maxFee) throw new FeeChanged(fee);
  const { amount, leg } = make(fee);
  return { payload: await buildPayload(keyring, chain, resources, leg), amount, fee };
}

/** Prices the gift without sending anything: what the charity's gift would be after AnomaPay's fee. */
export async function quoteGift(keyring: UserKeyring, chain: AnomaChain, resources: AppResource[], total: bigint, charity: Address, receiptFor: (amount: bigint) => Hex) {
  const { amount, fee } = await spendAll(keyring, chain, resources, total, (amt) => ({
    receivers: [{ type: "EvmAddress", address: chain.genericCallForwarderAddress, quantity: amt, token: chain.usdc }],
    calls: giftCalls(chain, charity, amt, receiptFor(amt)),
  }));
  return { amount, fee };
}

export type Submitted = { requestId: string; amount: bigint; fee: bigint };

/** Sends the whole balance into PrivateGifts as one gift to `charity`. `receiptFor` seals the receipt for the final
 *  amount. This moves funds. */
export async function submitGift(keyring: UserKeyring, chain: AnomaChain, resources: AppResource[], total: bigint, charity: Address, receiptFor: (amount: bigint) => Hex, maxFee: bigint): Promise<Submitted> {
  const { payload, amount, fee } = await spendAll(keyring, chain, resources, total, (amt) => ({
    // The USDC leaves the shielded pool to the GenericCallForwarder, which then runs the calls in the same transaction.
    receivers: [{ type: "EvmAddress", address: chain.genericCallForwarderAddress, quantity: amt, token: chain.usdc }],
    calls: giftCalls(chain, charity, amt, receiptFor(amt)),
  }), maxFee);
  const { requestId } = await post<{ requestId: string }>(`${BACKEND}/transactions/${chain.network}`, toBackend(payload));
  return { requestId, amount, fee };
}

/** Sends the whole balance back to the donor's own AnomaPay address, privately. This moves funds. */
export async function submitSendBack(keyring: UserKeyring, chain: AnomaChain, resources: AppResource[], total: bigint, payAddress: string, maxFee: bigint): Promise<Submitted> {
  if (!isValidPayAddress(payAddress)) throw new Error("That isn't an AnomaPay address.");
  if (payAddress === getPayAddressFromKeyring(keyring)) throw new Error("That's this gift's own address: paste your AnomaPay address.");
  const to = decodePayAddress(payAddress);
  const { payload, amount, fee } = await spendAll(keyring, chain, resources, total, (amt) => ({
    receivers: [{ type: "AnomaAddress", userPublicKeys: to, quantity: amt, token: chain.usdc }],
  }), maxFee);
  const { requestId } = await post<{ requestId: string }>(`${BACKEND}/transactions/${chain.network}`, toBackend(payload));
  return { requestId, amount, fee };
}

export type TxStatus = { requestId: string; status: "pending" | "validating" | "proofGeneration" | "broadcast" | "completed" | "failed"; transactionHash?: Hex | null; error?: string | null };
export const txStatus = (requestId: string) => request<TxStatus>(`${BACKEND}/transactions/${encodeURIComponent(requestId)}`);

/** Waits for a submitted transaction to finish; returns its Arbitrum hash. */
export async function waitForTx(requestId: string, onStatus?: (s: TxStatus["status"]) => void, timeoutMs = 10 * 60_000): Promise<Hex> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const r = await txStatus(requestId);
    onStatus?.(r.status);
    if (r.status === "failed") throw new TxFailed(r.error || "AnomaPay couldn't complete the transaction.");
    if (r.status === "completed" && r.transactionHash) return r.transactionHash;
    if (Date.now() > end) throw new Error("AnomaPay is still working on it. Reopen this gift later to see how it went.");
    await new Promise((res) => setTimeout(res, 2500));
  }
}
