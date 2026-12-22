// Contract addresses as plain strings, with no wallet library attached, so pages that only show addresses (the
// homepage's contract table) don't pull thirdweb into the first download. lib/contracts and lib/c4c re-export these.

/** Polygon: the original C4C (2023 thirdweb token). */
export const C4C_ADDRESS = "0x8Fd0195469b51a935dC3C48617ced6B400E38C9C";
/**
 * Arbitrum One: USDC gifts wait here under the charity's wallet until the charity claims them, accepting the fee
 * (2.5%, or 2% with 1,000,000 C4C locked). Deployed 2026-12-06, Sourcify exact match.
 */
export const CHARITY_CLAIMS = "0x1AC1890FBe14C3d923f77BFc58824Fa1593f0E1e";
/**
 * Arbitrum One: grant voting (plain: one unit of locked-C4C power is one vote; the treasury Safe can't vote) and the endowment, all
 * administered by the Arbitrum Safe. Deployed 2026-12-06 by script/DeployGovernanceArbitrum.s.sol; Sourcify exact matches.
 */
export const ARB_GOVERNANCE = {
  governor: "0x0fed52063C876eB70219E58Ab6C6578bF3d0ee84",
  pool: "0xb476C75a30Fa022d993376BCF96855bdf3886d0E",
  distributor: "0xF71372dD4b54C755a96cA49b7aB8D95c80671265",
  timelock: "0xe021a9b8C9939a32D7979cF05eB010AC38224334",
  reserve: "0xA7Be81eB6e8Ce363D73387d1898A6cC3e2d2488D",
  /** Arbitrum block the contracts were deployed in: event scans start here. */
  fromBlock: 530907559,
};
/** Arbitrum: the new C4C, the lock and the Founder Pass. */
export const ARB_C4C = "0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D";
export const C4C_LOCK = "0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8";
export const FOUNDER_PASS = "0x343Fe1B08b33aa1D6ba5D177922ECa3E15A09e76";
/** The endowment (StrategicReserve) on Arbitrum. */
export const STRATEGIC_RESERVE = ARB_GOVERNANCE.reserve;
/**
 * Arbitrum One: private gifts. A gift paid through this contract lands in CharityClaims with the contract, not a person,
 * as its donor of record; the donor keeps a sealed receipt. Gifts never claimed within 365 + 30 days, and stray USDC,
 * go on to the fallback charity Safe 0x6052C6559eD5e5CbE74Ac0D42205Ad4A1CFBEd43. Deployed 2026-12-22, Sourcify exact.
 */
export const PRIVATE_GIFTS = "0xF8FdE3050f22C501CA902F838fa6128B256903EC";
export const PRIVATE_GIFTS_FROM_BLOCK = 535555752;
