// The charity's side of its Bitcoin vault. The 12 words are made and used only in this browser; the server only
// ever receives the public key (xpub) and signatures. Rules shared with the server: server/src/vaultCore.ts.
import { HDKey } from "@scure/bip32";
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { hex } from "@scure/base";
import * as btc from "@scure/btc-signer";
import * as vc from "../../server/src/vaultCore";

export const VAULT_FEE_BPS = vc.VAULT_FEE_BPS;
export const VAULT_CSV_BLOCKS = vc.VAULT_CSV_BLOCKS;
/** Claims from this size pay the platform fee; smaller ones pay none (the fee would be below Bitcoin's 546-sat output minimum). */
export const FEE_FROM_SATS = Math.ceil((vc.DUST_SATS * 10_000) / vc.VAULT_FEE_BPS);

const normalize = (w: string) => w.trim().toLowerCase().split(/\s+/).join(" ");
export const newWords = () => generateMnemonic(wordlist, 128);
export const wordsValid = (w: string) => validateMnemonic(normalize(w), wordlist);

/** The vault account (BIP48 P2WSH) of a set of 12 words: what the server is given, and the signing key. */
export function vaultAccount(words: string) {
  const root = HDKey.fromMasterSeed(mnemonicToSeedSync(normalize(words)));
  const account = root.derive(vc.VAULT_ACCOUNT_PATH);
  return { xpub: account.publicExtendedKey, fingerprint: vc.fingerprintHex(root), account };
}

export const isBitcoinAddress = (a: string) => {
  try { btc.Address(vc.NET).decode(a.trim()); return true; } catch { return false; }
};

export type VaultCoin = {
  txid: string; vout: number; value: number; confirmed: boolean; height: number | null; index: number; address: string;
  witness_script: string; recoverable_at_height: number | null; charity_xpub?: string; platform_xpub?: string;
};
export type VaultStatus = {
  enabled: boolean; set_up: boolean; fee_bps?: number; csv_blocks?: number; tip_height?: number | null; fee_rate?: number;
  treasury_address?: string; platform_xpub?: string; platform_fingerprint?: string; charity_xpub?: string; charity_fingerprint?: string;
  descriptor?: string; coins?: VaultCoin[]; claimable_sats?: number; pending_sats?: number; platform_fee_sats?: number;
};

/** Each coin's script, rebuilt from the keys: never trust a script the server sends without checking it. */
function inputsOf(s: VaultStatus, coins: VaultCoin[]) {
  return coins.map((c) => {
    // Every coin must belong to the charity's own key (the one its 12 words make).
    if (c.charity_xpub && c.charity_xpub !== s.charity_xpub) throw new Error("A vault coin was made with a different key. Nothing was signed.");
    const script = vc.vaultScript(vc.vaultKeys(s.charity_xpub!, c.platform_xpub ?? s.platform_xpub!, c.index));
    if (hex.encode(script) !== c.witness_script || vc.vaultAddress(script) !== c.address) throw new Error("A vault coin doesn't match your vault's keys. Nothing was signed.");
    return { txid: c.txid, vout: c.vout, value: c.value, script, index: c.index };
  });
}

/**
 * Builds and signs a claim of every confirmed coin: the platform fee to the treasury, the rest less the network fee
 * to `to` (the charity's wallet or exchange deposit address).
 */
export function buildClaim(words: string, s: VaultStatus, to: string, rate: number) {
  const { xpub, account } = vaultAccount(words);
  if (xpub !== s.charity_xpub) throw new Error("These 12 words don't match your vault.");
  if (!isBitcoinAddress(to)) throw new Error("Enter a Bitcoin address to receive the claim.");
  const inputs = inputsOf(s, (s.coins ?? []).filter((c) => c.confirmed));
  const total = inputs.reduce((a, i) => a + i.value, 0);
  if (!inputs.length) throw new Error("There's no confirmed Bitcoin in your vault yet.");
  const fee = vc.claimFee(total);
  const withFee = (mine: number): vc.ClaimOutput[] =>
    fee ? [{ address: to.trim(), amount: mine }, { address: s.treasury_address!, amount: fee }] : [{ address: to.trim(), amount: mine }];
  const sign = (outputs: vc.ClaimOutput[]) => {
    const tx = vc.vaultSpend(inputs, outputs);
    const sigs = inputs.map((i, idx) => vc.signDigest(account.deriveChild(0).deriveChild(i.index).privateKey!, vc.spendDigest(tx, idx, i)));
    return { tx, sigs };
  };
  // Size it with real signatures (the platform's slot is the same length), then set the network fee.
  const draft = sign(withFee(Math.max(total - fee - 1_000, vc.DUST_SATS)));
  const vsize = vc.finalize(draft.tx, inputs.map((i, idx) => vc.claimWitness(draft.sigs[idx]!, draft.sigs[idx]!, i.script))).vsize;
  const minerFee = Math.ceil((vsize + 2) * Math.max(1, rate));
  const amount = total - fee - minerFee;
  if (amount < vc.DUST_SATS) throw new Error("After fees there's too little to claim. Wait for more donations.");
  const outputs = withFee(amount);
  const final = sign(outputs);
  return {
    body: { inputs: inputs.map((i) => ({ txid: i.txid, vout: i.vout })), outputs, sigs: final.sigs.map((x) => hex.encode(x)) },
    summary: { total, fee, minerFee, amount },
  };
}

/** Coins the charity can move alone (a year after each one confirmed), signed with its recovery key. Raw tx to broadcast anywhere. */
export function buildRecovery(words: string, s: VaultStatus, to: string, rate: number) {
  const { xpub, account } = vaultAccount(words);
  if (xpub !== s.charity_xpub) throw new Error("These 12 words don't match your vault.");
  if (!isBitcoinAddress(to)) throw new Error("Enter a Bitcoin address.");
  const ready = (s.coins ?? []).filter((c) => c.confirmed && c.recoverable_at_height != null && s.tip_height != null && s.tip_height >= c.recoverable_at_height);
  const inputs = inputsOf(s, ready);
  if (!inputs.length) throw new Error("No coins are a year old yet.");
  const total = inputs.reduce((a, i) => a + i.value, 0);
  const signed = (amount: number) => {
    const tx = vc.vaultSpend(inputs, [{ address: to.trim(), amount }], true);
    return vc.finalize(tx, inputs.map((i, idx) => vc.recoveryWitness(vc.signDigest(account.deriveChild(1).deriveChild(i.index).privateKey!, vc.spendDigest(tx, idx, i)), i.script)));
  };
  const minerFee = Math.ceil((signed(total - 1_000).vsize + 2) * Math.max(1, rate));
  return { ...signed(total - minerFee), total, minerFee };
}
