# C4C Cause-Endowment — Design Doc (IP-RWA + Strategic Reserve)

**Status:** Design / research — no contracts written. Counsel- and compliance-gated.
**Author:** Claude (2026-06-30)
**Builds on:** the working donation app and the existing
Diamondz/BRMG Story-Protocol stack.

> **One-line:** Turn each charity into a verified, licensable **Story IP-NFT business
> (an RWA)**, and back the whole system with a **Strategic Reserve endowment** whose *yield*
> — not its principal — perpetually funds approved causes, governed by C4C.

---

## 1. Why

The donation app (now shipped) makes C4C donations real, but it's still "spend-and-gone":
a donation is sent once and the token has no structural backing or utility. This design adds
three things that compound:

1. **Charities become businesses** — each is a Story IP Asset (NFT) that can *license* its
   brand/content/impact-data, earning ongoing royalties.
2. **C4C gets real backing + a job** — a Strategic Reserve gives it a treasury-backed book
   value, and C4C (an ERC20Votes token) governs how the reserve's yield is distributed.
3. **Donations become perpetual** — the endowment model preserves principal and spends only
   yield → "give once, fund forever."

---

## 2. The compliance spine: KYB/KYC is *intrinsic*, not bolted on

Creating a charity here = **creating an on-chain business (an IP-NFT issuer)**. You cannot
mint a real-world-asset that represents a business without verifying the business. So the
verification gate sits at the **front** of onboarding, and everything downstream inherits it:

```
Apply ─► KYB (verify the org) ─► Approve ─► Mint Story IP-NFT ─► eligible for reserve grants
                                                                    │
Donor ─► (donate freely, no KYC) ───────────────────────────────────┘
Donor ─► (hold a financial/royalty share) ─► KYC required
```

- **KYB (charity / business):** we already collect `registration_number`, `tax_id`, country,
  and contact in `charity_applications`. The `/admin` approval page (added in PR #3
  `feat/verify-donation-and-admin`, not yet merged to `main`) becomes a **KYB checkpoint**:
  verify the org is a real registered nonprofit/entity (charity registry / IRS EIN / Companies
  House equivalent) before the IP-NFT is minted. Reuse the **Sumsub** pipeline already live for
  BRMG (KYB flow) + write the verified status into `ComplianceRegistry.canHold`-style gating.
- **Donor KYC:** *donating* stays permissionless (good UX, low reg surface). KYC is required
  **only** when a donor takes a *financial* position — i.e. holds a royalty-bearing fractional
  IP share (see §5). That single line is what keeps the securities surface contained.

This is the key insight: because the business must be verified to exist on-chain at all, the
"is this a security / is this a registered charity" questions are answered at creation time,
not retrofitted.

---

## 3. Architecture overview

```
                         ┌──────────────────────────────────────────┐
                         │            STORY PROTOCOL (L1)            │
   charity approved ───► │  IPAssetRegistry: mint Charity IP-NFT     │
   (after KYB)           │  + PIL license terms + Royalty Module     │
                         │  (optional) CauseShare = fractional IP    │
                         └───────────────┬──────────────────────────┘
                                         │ licensing royalties
                                         ▼
   ┌──────────────────────────────────────────────────────────────────────┐
   │                         POLYGON (value layer)                          │
   │                                                                        │
   │  Donor ──donate C4C/USDC──► SplitRouter ──┬─ X% ► Charity vault        │
   │                                           └─ Y% ► Strategic Reserve     │
   │                                                                        │
   │  Strategic Reserve (endowment)                                         │
   │    • corpus: tokenized T-bills (USDY/OUSG) + USDC                       │
   │    • deployed into Morpho/Aave ERC-4626 vaults → yield                 │
   │    • owns the C4C/USDC DODO pool (Protocol-Owned Liquidity)            │
   │    • preserve principal; only yield is spendable                       │
   │                                                                        │
   │  Each epoch: yield ──► EpochDistributor ──► approved charities         │
   │                           ▲ weights from C4C (ERC20Votes) governance   │
   └──────────────────────────────────────────────────────────────────────┘
```

Story IP lives on Story's L1 (Homer, `$IP`); C4C, the reserve, and value flows live on
Polygon. The two are linked by the bridge work (see §8).

---

## 4. Strategic Reserve (the "RWA with a strategic reserve")

The centerpiece. An **endowment**, not an Olympus rebasing machine.

### 4.1 Corpus & yield
- Corpus held in **conservative, audited yield-bearing RWAs**: tokenized US Treasuries
  (USDY/OUSG-class) and USDC, wrapped via **ERC-4626** vaults and/or supplied to **Morpho**
  (live on Polygon 137 and Arbitrum 42161, confirmed).
- **CHOSEN POLYGON YIELD VENUE (2026-06-30):** the **Compound USDC** MetaMorpho vault
  `0x781FB7F6d845E3bE129289833b04d43Aa8558c42` (curator **Gauntlet**), verified on-chain:
  `asset() = native USDC 0x3c499c…` (6-dec), name "Compound USDC", ~$1M TVL, 10% performance
  fee. Wired via `script/DeployEndowmentPolygon.s.sol` (StrategicReserve + ERC4626YieldAdapter
  → `addSink`). ⚠️ Diligence/gates before meaningful corpus: review the vault's **per-market
  concentration** (the "45%" guard) and its oracle; the `IYieldSink` abstraction lets us split
  across or swap vaults without touching the reserve.
- **Preserve principal, spend yield.** A high-water-mark accounting rule: the distributable
  amount each epoch = `vault_assets - corpus_principal` (realized yield only). The corpus is
  never sold to fund grants.

### 4.2 Protocol-Owned Liquidity
- The reserve **owns the C4C/USDC DODO liquidity** (your existing one-sided DPP becomes
  reserve-owned). This gives C4C a permanent, protocol-controlled liquidity floor instead of
  mercenary LPs — the one piece we borrow from Olympus (POL), without the minting.

### 4.3 Why C4C's ownerless/fixed-supply nature is a feature here
- C4C can't be minted (MINTER_ROLE renounced) and has no admin. That means the reserve
  **cannot** inflate C4C to paper over shortfalls — the endowment must be backed by *real*
  yield. This makes the "treasury-backed token" claim honest, and C4C a credibly-neutral
  governance token. (Contrast: Olympus mints OHM; we deliberately don't.)

### 4.4 Backing metric (repurpose the TokenTracker panel)
- **Repurpose, don't remove,** the existing `TokenTracker` component on the landing page:
  swap its hardcoded/faked stats for a real **Reserve Backing per C4C** =
  `reserve_net_asset_value / C4C_circulating`. (This supersedes the "fix the fake stats"
  TokenTracker task — same component, now sourced from
  on-chain vault balances rather than client-side fixes; surveilled by Databricks.)

### 4.5 Contracts (PROPOSED — new, do not exist in this repo yet)
> These filenames/identifiers are a proposed design, not files present here. They would be
> built in a dedicated contracts repo (BRMG-style) and reuse OZ + existing patterns.
- `StrategicReserve.sol` — custody + accounting (principal high-water mark, deposit/curate,
  epoch yield calc). Admin = BRMG-style Safe; keeper role for rebalances.
- `SplitRouter.sol` — receives donations, splits charity/reserve by a configurable bps.
- `EpochDistributor.sol` — pulls the epoch's distributable yield and pays approved charities
  by governance weight.
- Yield adapters: reuse your **`IYieldSink` Aave/Morpho** work from `TemplatePresaleV2`.

---

## 5. Charity = Story IP-NFT (the "business as RWA")

On Story, an **IP Asset is an ERC-721 NFT + smart contracts** that embed licensing terms
(via **PIL**) and revenue logic (via the **Royalty Module**).

### 5.1 On approval (post-KYB)
- Mint a **Charity IP-NFT** with metadata = brand, mission, campaign content, impact reports.
- Attach a **PIL** license defining commercial-use / derivative / attribution terms so the
  charity's brand and content can be licensed (sponsors, merch, **AI-training datasets of
  impact data**). The **Royalty Module** streams licensing income back to the charity vault.

### 5.2 Optional: fractional cause shares (`CauseShare`)
- Reuse **BRMG Catalog Shares** (`CatalogShare` dividend ERC-20 + factory + `RoyaltyShareLocker`
  + `ComplianceRegistry`) to let supporters hold a *share* of a cause's IP and receive a slice
  of its licensing royalties.
- ⚠️ **This is the securities line.** A royalty-paying share is almost certainly a security
  (Howey). Two-tier design:
  - **Non-financial "supporter badge"** (default): on-chain recognition / governance weight,
    **no** revenue right → no KYC, broad reach.
  - **Financial `CauseShare`** (royalty-bearing): **KYC-gated** via ComplianceRegistry +
    Sumsub, mirroring your BRMG Tier-2 506(c) flow. Off by default; counsel sign-off per cause.

---

## 6. C4C governance (the endowment's steering wheel)

- C4C is **ERC20Votes** → use it directly for governance (snapshot/Governor-style).
- Each epoch, C4C holders vote on **allocation weights** across approved charities; the
  `EpochDistributor` pays out the yield by those weights. Optionally blend governance weight
  with objective **impact metrics** and each charity's IP-licensing performance.
- This is C4C's real utility: it doesn't promise price appreciation (Howey-safe) — it confers
  **control over where charitable yield goes**.

---

## 7. The full loop

1. **Donate** C4C/USDC → `SplitRouter` → X% to the charity now, Y% to the Strategic Reserve.
2. **Reserve** deploys corpus → tokenized T-bills / Morpho vault → **yield** (principal preserved).
3. **Epoch** → `EpochDistributor` pays the realized yield to approved charities by C4C
   governance weight.
4. **Charity IP-NFT** licenses brand/content → **royalties** back to the charity (and, if
   enabled + KYC-gated, to `CauseShare` holders).
5. Repeat — the corpus grows as donations route into it, so the perpetual grant stream grows.

---

## 8. Cross-chain (Story L1 ↔ Polygon)

- IP registry/royalties live on **Story (Homer, `$IP`)**; C4C/reserve/value live on **Polygon**.
- Minimal coupling: keep the **IP layer authoritative on Story**, mirror "charity X = IP-NFT Y +
  verified" to Polygon for the distributor's eligibility checks.
- Reuse the C4C bridge research: **LayerZero OFT Adapter** (canonical, since C4C is ownerless →
  CCT self-serve is blocked) or **deBridge** for value movement if needed. Most flows can stay
  on Polygon; only IP attestations cross.

---

## 9. Vendor-native infra mapping

- **Temporal** — durable keepers: epoch yield calc + distribution, reserve rebalance, Story
  royalty-claim, KYB/KYC status sync. (Same shape as your BRMG vCPM/intake keepers.)
- **Confluent** — event spine: `c4c.donation.split`, `c4c.reserve.rebalanced`,
  `c4c.epoch.distributed`, `c4c.ip.licensed`, `c4c.kyb.verified`.
- **MongoDB** — append-only audit + read models (reserve NAV history, grant ledger, IP-license
  ledger, holder/governance snapshots).
- **Databricks** — surveillance + reporting: reserve NAV & backing-per-C4C, yield, depeg/oracle
  alerts (→ auto-pause distributions or rebalance), and **impact reporting** per cause.

---

## 10. Risks & gates

| Risk | Mitigation |
|------|-----------|
| Royalty-bearing fractional shares = securities | Two-tier: non-financial badge default; financial `CauseShare` KYC-gated (BRMG Tier-2 pattern); counsel per cause. |
| Charitable-funds control / money transmission | Counsel-gated (same gate as BRMG deeds); reserve governance + payout structure reviewed before mainnet. |
| Reserve corpus loss (issuer/depeg/contract) | Conservative audited RWA issuers; ERC-4626 caps; Databricks depeg alerts → auto-pause; principal high-water-mark accounting. |
| "Backing per C4C" misread as a price promise | Label as book value, not market price; no appreciation marketing (Howey), consistent with your $BRMG stance. |
| Story L1 dependency / cross-chain | Keep value on Polygon; IP attestations mirrored, not value-critical; bridge via LayerZero OFT. |
| KYB false-positives (fake "charity") | Sumsub KYB + manual `/admin` review + registry/EIN check before mint; revocable eligibility. |

---

## 11. Phased rollout (proposed)

- **Phase 0 — this doc + counsel review** of the reserve/securities/charity structure.
- **Phase 1 — Strategic Reserve (testnet):** `SplitRouter` + `StrategicReserve` + one ERC-4626
  yield adapter (Morpho) + the real **backing-per-C4C** metric on the site. *No IP, no
  governance yet* — proves the endowment.
- **Phase 2 — Story IP-NFT on approval:** mint Charity IP-NFT + PIL at the `/admin` approval
  step (KYB-gated). Licensing/royalty wiring. *Non-financial supporter badge only.*
- **Phase 3 — C4C governance epoch:** Governor over `EpochDistributor`; holders steer yield.
- **Phase 4 — financial `CauseShare`** (KYC-gated, counsel sign-off) — optional, last.

Each phase is independently useful and independently shippable.

---

## 12. Open questions (for owner)

1. **Donation split** — fixed (e.g. 80% charity / 20% reserve) or donor-chosen slider?
2. **Reserve issuers** — which tokenized-treasury product(s) are acceptable on Polygon?
3. **Epoch length** — monthly? quarterly? And governance cadence to match.
4. **Phase-1 scope** — start with the reserve only (fastest path to "real backing"), per the
   phased plan?
5. **Genesis cause** — pick one verified charity to be the first IP-NFT + reserve grantee
   (mirrors how BRMG used a Genesis IP NFT / deed).
