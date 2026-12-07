# C4C Grant Governance — Design (DRAFT, counsel-gated)

**Status:** design only — no contracts written, nothing deployed. For owner + counsel review.
**Depends on:** `docs/CAUSE-ENDOWMENT-DESIGN.md` (Strategic Reserve) and `docs/CAUSE-IP-DESIGN.md` (Cause-IP).

## 1. Summary

Add a **DAO that votes, each epoch, how to allocate a Community Grant Pool across
pre-vetted charities.** The pool is funded by protocol income — **C4C trading fees +
Strategic Reserve yield + Cause-IP licensing royalties** — **not** by skimming donations
(direct donations continue to go 100% to the chosen charity). Voting is **quadratic with a
per-wallet cap** to blunt C4C's token concentration.

This is the Phase-2 governance layer the endowment was built for: `StrategicReserve.distributeYield()`
is already gated behind `DISTRIBUTOR_ROLE`, explicitly so a governance-weighted distributor
can hold it later. C4C is already an `ERC20Votes` token, so no new token is needed.

## 2. Goals / non-goals

**Goals**
- A transparent, on-chain pool of *protocol-generated* funds earmarked for charity.
- Community decides **allocation** (how to divide each epoch's pool) among an **already-vetted**
  charity set.
- Voting that can't be trivially captured by the top C4C wallets (~45% one holder, ~76% top 3).

**Non-goals (v1)**
- The DAO does **not** vote on charity *eligibility* — vetting stays with admin + `ComplianceRegistry`
  (KYC), keeping the legal surface smaller. (Eligibility governance is a possible v2.)
- No change to direct donations — they remain a straight C4C transfer to the charity.
- No new token, no token sale.

## 3. Money flow

```
Direct donation ─────────────────────────────► Charity wallet   (unchanged, 100%)

Community Grant Pool  ◄─ (a) C4C trading fees   (DEX/curve fee cut)
        │             ◄─ (b) Reserve yield      (StrategicReserve.distributableYield each epoch)
        │             ◄─ (c) Cause-IP royalties (Story royalty vaults → claimed → bridged)
        │
        │   C4C holders vote (quadratic, capped, identity-gated)
        ▼
   GrantGovernor  ──proposal passes──►  EpochDistributor (holds DISTRIBUTOR_ROLE)
        │                                        │
        │  "epoch N: [charityA 40%, charityB 35%, charityC 25%]"
        ▼                                        ▼
   Timelock delay                        reserve.distributeYield(charity, amount) ×N
```

## 4. Pool funding (three sources)

All three settle to **USDC on Polygon** in a single `GrantPool` contract (or the reserve's
distributable balance — see §7). Each source is independently switchable and rate-limited.

**(a) C4C trading fees.** The C4C/USDC venue on ShadowzDex (`DodoAdapter`, pool `0x958bAd29…`,
`feeBps = 15`) and/or the DODO pool's LP fees. A keeper periodically sweeps the protocol's fee
share into the pool. *Open:* confirm which fee stream is actually protocol-owned vs LP-owned.

**(b) Strategic Reserve yield.** Each epoch, `StrategicReserve.distributableYield()` (= `totalAssets − principal`,
principal never touched) is the yield available. Instead of an admin sending it somewhere, the
`EpochDistributor` routes it per the DAO vote. This is the core "give forever" engine.

**(c) Cause-IP royalties.** Charities registered as Story IP Assets accrue licensing income to
their royalty vault (genesis vault `0xcAd1D0…`). A keeper claims and bridges a configurable
protocol share to the pool. (Story is its own L1 → needs the existing deBridge/LayerZero seam.)

> Donations are deliberately **excluded** as a source (owner decision) — keeps direct giving
> untaxed and reduces money-transmission/solicitation exposure.

## 5. Eligible charities

The votable set = charities that are **already approved** (admin) **and** either KYC-cleared via
`ComplianceRegistry` or registered as a `CauseIPNFT` cause on Story. Reuse, don't rebuild:
- `ComplianceRegistry` (Polygon `0xD33DBb58…`) — the existing KYC/eligibility gate.
- `CauseIPNFT` (Story `0xBA647315…`) — the on-chain cause registry (genesis = the C4C Fund).

A thin `EligibleCharities` view (or an allowlist the admin Safe maintains) exposes the current
votable set + each charity's payout address. Ineligible/removed charities can't receive a grant
even if voted.

## 6. Governance model

**What's voted:** one proposal per epoch — a set of `(charity, weightBps)` summing to 100%,
applied to that epoch's pool. Charities must be in the eligible set at execution time.

**Voting power — quadratic + capped + identity-gated.**
- **Quadratic:** a voter's weight = `sqrt(votingStake)`, so 100× the stake buys 10× the influence,
  not 100×. Directly targets the 45%/76% concentration.
- **Sybil resistance (required for quadratic to mean anything):** without it, a whale just splits
  tokens across wallets and beats quadratic. Gate voting behind **one-identity-per-voter** using the
  ecosystem's existing **Sumsub → `ComplianceRegistry`** KYC. Only verified, unique identities vote.
- **Per-wallet cap:** even post-quadratic, cap any single identity at e.g. **5–10%** of total voting
  weight, as a belt-and-suspenders backstop.
- **Stake basis (open decision):** quadratic over **C4C balance/`getVotes()`** (works today) *or* over
  **recorded donations** (aligns power with giving). Recommend donations-based if we can index them;
  C4C-votes-based as the simpler start.

**Mechanism:** OpenZeppelin `Governor` (`GovernorVotes` + `GovernorTimelockControl`) with a custom
`GovernorVotesQuadratic`-style counting module + the identity gate. Timelock delay before execution
so a bad proposal can be contested.

## 7. Contracts

**Reuse (deployed):**
- C4C `0x8Fd0195469b51a935dC3C48617ced6B400E38C9C` — `ERC20Votes`, the governance token (delegation required to vote).
- `StrategicReserve` `0x49bcc65527d6966F3D83848CF6aeB899Fe47f93e` — `distributeYield(to, amount)` behind `DISTRIBUTOR_ROLE`.
- `ComplianceRegistry` `0xD33DBb5811a413e17961DfC1Bc1ec447297983f3` — KYC/eligibility.
- `SplitRouter` (in `contracts/src/`) — reused/extended to route fee/royalty legs into the pool.
- Admin/custody Safe `0xdF46A5083C01C82b2e70fF97E9cf27fC80000851`.

**New:**
- `GrantPool` — custodies the USDC pool from the three sources; only the `EpochDistributor` can pull.
  (Alternative: skip a separate pool and let sources land in the reserve's *distributable* balance so
  `distributeYield` is the single spend path — decide in §14.)
- `GrantGovernor` — OZ Governor on C4C votes, quadratic counting + identity gate + Timelock.
- `EpochDistributor` — holds `DISTRIBUTOR_ROLE` on the reserve (and/or spends `GrantPool`); executes a
  passed proposal by paying each charity its `weightBps × epochPool`. Enforces: recipients ∈ eligible set,
  weights sum to 100%, one execution per epoch.
- `GovernorTimelock` — standard OZ timelock; owner = Governor, admin migrated off the deployer to the Safe.

## 8. Epoch lifecycle

1. **Accrue** — keepers sweep fees/royalties into the pool; reserve yield accrues.
2. **Snapshot** — at epoch start, snapshot the pool size + eligible charity set + voter weights.
3. **Propose** — a proposer (council or any holder above a threshold) submits `(charity, weightBps)[]`.
4. **Vote** — quadratic, identity-gated, capped, over the voting period.
5. **Queue → Timelock** — passing proposal is queued; delay elapses.
6. **Execute** — `EpochDistributor` pays each charity; emits per-grant events (auditable on-chain).
7. **Repeat** next epoch. Principal in the reserve is never spent — only yield/fees/royalties.

## 9. Parameters (defaults for review — all configurable by the Safe/timelock)

| Param | Default (proposed) | Notes |
|---|---|---|
| Epoch length | 30 days | matches "Yield to causes (30d)" |
| Trading-fee share to pool | TBD % of `feeBps=15` | confirm protocol-owned portion |
| Royalty share to pool | TBD % | rest stays with the cause |
| Per-identity vote cap | 5–10% | backstop vs concentration |
| Proposal threshold | TBD | who can propose |
| Quorum | TBD | min participation to execute |
| Timelock delay | 24–48 h | contest window |
| Voting basis | C4C `getVotes()` **or** donations | §6 open decision |

## 10. Frontend (later phase)

- `/govern` (or a Cause-IP-adjacent tab): current pool size (live, from the pool contract), open
  proposal, your voting power, cast vote, past epochs' allocations (all on-chain reads — same
  null-safe pattern as the reserve/Cause-IP cards).
- Read-only until a wallet connects + identity verified.

## 11. Legal / compliance (COUNSEL-GATED — do not deploy to mainnet before sign-off)

- **Charitable solicitation / money transmission:** governing distribution of funds earmarked for
  charity may trigger registration/MTL obligations. Excluding donations from the pool (fees/yield/royalties
  only) reduces but does not remove exposure.
- **Securities / Howey:** a token whose holders vote to direct a fee-funded yield pool can look like a
  profit-sharing/management arrangement. Grants must go to charities (not token holders); no pro-rata
  payouts to voters. Keep governance about *charitable allocation*, never holder returns.
- **Identity/KYC for voting:** quadratic voting needs unique-human gating; reuse Sumsub + `ComplianceRegistry`.
  Storing/processing voter identity has privacy obligations (mirror the KYC pipeline's service-role-only PII).
- **Same posture as the deeds/endowment work:** counsel sign-off + testnet first, admin → Safe, no
  appreciation/return marketing.

## 12. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Whale capture of grant votes | quadratic + per-identity cap + identity gate; consider donor-weighted basis |
| Sybil (split tokens to beat quadratic) | KYC unique-identity gate is mandatory for quadratic |
| Malicious/parasitic proposal | eligible-set enforced at execution + timelock contest window |
| Pool source mis-scoped (LP vs protocol fees) | confirm ownership before wiring source (a) |
| Reserve principal at risk | unchanged — only `distributableYield` is ever spent; `distributeYield` reverts above it |
| Story→Polygon royalty bridge failure | best-effort claim; pool tolerates a source being $0 an epoch |

## 13. Phased rollout

1. **This doc → counsel review.**
2. **Source (b) only first** (reserve yield via `EpochDistributor`, admin-proposed, no quadratic) on **Amoy testnet** — proves the distribute path end-to-end with the least surface.
3. Add `GrantGovernor` + quadratic + identity gate on testnet.
4. Wire sources (a) trading fees and (c) Cause-IP royalties.
5. Frontend `/govern`.
6. Counsel sign-off → mainnet, admin → Safe/timelock.

## 14. Open decisions (need owner + counsel)

- **Pool vs reserve-distributable:** separate `GrantPool` contract, or land everything in the reserve's
  distributable balance so `distributeYield` is the only spend path? (Leaning: reserve-distributable for
  yield; separate pool for fees/royalties, since those aren't "reserve yield.")
- **Voting basis:** C4C `getVotes()` (works today) vs donations-weighted (needs a donation-weight oracle).
- **Trading-fee ownership:** which portion of the C4C venue/DODO fees is protocol-owned and sweepable.
- **Proposer set:** open (threshold) vs a curated council that proposes, holders ratify.
- **Quorum / thresholds / cap %** — concrete numbers.
