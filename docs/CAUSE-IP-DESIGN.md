# C4C Cause-IP — Design Doc (BRMG-patterned IP-RWA, Hybrid capped recoupment)

> Sibling to [`CAUSE-ENDOWMENT-DESIGN.md`](./CAUSE-ENDOWMENT-DESIGN.md). That doc specs the
> Strategic Reserve endowment (built in PR #5: `StrategicReserve` + `SplitRouter` +
> `ERC4626YieldAdapter`). **This** doc specs the *cause-IP* layer — registering a charity as a
> real **Story IP Asset** and fractionalizing its licensing royalties, **BRMG-style**, into a
> hybrid that funds the cause first and pays early backers a *capped* return.

## 0. Locked decisions (owner, 2026-06-30)

| Question | Decision |
|----------|----------|
| Royalty flow | **Hybrid: cause + capped backer tranche.** Most licensing royalties fund the cause (→ endowment); a capped minority tranche pays early backers as dividend shares. Backer tranche is a security → KYC/accreditation-gated, counsel-gated. |
| Chain / IP home | **Story L1 + Polygon bridge.** Real Story IP Assets (IP-NFT + PIL + Royalty Module) on Story; shares + USDC payout on Polygon via a `RoyaltyShareLocker`-style bridge. |
| Build approach | **Native, BRMG-patterned.** Clean C4C contracts that reuse BRMG's proven patterns (magnified-dividend-per-share accumulator, ERC-1404 gating, locker bridge) — purpose-shaped for causes + the endowment, no `brmg-onchain-royalties` coupling. |

## 1. Why "upgraded like BRMG"

BRMG's `CatalogShare` is a dividend-paying ERC-20 fraction of a Story IP Asset's Royalty Token:
licensing income claimed on Story is swapped to USDC, bridged to Polygon, and streamed pro-rata
to KYC'd holders via a follow-the-holder dividend accumulator (no per-funding snapshots, funded
USDC never admin-withdrawable). We reuse that machinery, but a charity can't pay perpetual
profit dividends to investors without colliding with nonprofit / securities / charitable-
solicitation law. So we **bend the payout**:

- The cause is the primary beneficiary (royalties grow the endowment that funds it forever).
- Early backers who fund the cause-IP launch get a **finite, capped** return (return of capital
  + a capped multiple), then their tranche flips off and 100% flows to the cause permanently.

This is a "demand-dividend / capped revenue-share" — backers are launch funders, not perpetual
rentiers. It is still a security (Howey) → KYC + accreditation gated, off by default, counsel
sign-off per cause.

## 2. Architecture overview

```
STORY L1 (Homer, $IP)                          POLYGON (137)
─────────────────────                          ────────────
CauseIPNFT  (ERC-721 IP Asset)                 CauseRoyaltyShare (ERC-1404 dividend ERC-20)
  + PIL license terms                            ├─ mirrors locked RT 1:1 (backer tranche)
  + Royalty Module  ──licensing USDC──┐          ├─ fund(usdc): HYBRID SPLIT
                                      │          │    • backer accrual (capped @ recoupCap)
CauseShareLocker (RT custody) ──lock──┤          │    • cause routing → endowment
        keeper bridges + funds  ──────┴──USDC──► └─ ComplianceRegistry gates backer holders
                                                 SplitRouter / StrategicReserve  (PR #5)
```

Authoritative IP lives on Story; Polygon holds the tradable backer shares, the USDC payout, and
the endowment. Only RT custody + net royalty USDC cross the bridge (keeper-driven), mirroring
BRMG's `RoyaltyShareLocker` model. C4C is ownerless → value-bridge, if ever needed, is LayerZero
OFT Adapter / deBridge (see endowment doc §8); the cause-IP flows themselves stay keeper-mediated.

## 3. Contracts (native, BRMG-patterned)

### 3.1 `CauseIPNFT` — Story L1 (Phase B)
ERC-721, one token per approved charity, registered as a Story **IP Asset**. Minted **post-KYB**
(charity is a verified legal entity). Metadata = brand, mission, campaign content, impact reports.
Attaches a **PIL** (commercial-use / derivative / attribution terms) so the cause brand + content
+ impact datasets can be licensed; the **Royalty Module** streams licensing income to the IP's
royalty vault. Patterned on BRMG `ArtistNFT`. Holds the Story **Royalty Token (RT)** position.

### 3.2 `CauseShareLocker` — Story L1 (Phase B)
Keeper (`MESSENGER_ROLE`) locks RT here and signals an equal mint of `CauseRoyaltyShare` on
Polygon; a holder `burnAndRelease`s on Polygon to redeem the underlying RT back on Story. 1:1
custody bridge, patterned on BRMG `RoyaltyShareLocker`. (RT scale is Story-native — confirm
6-dec vs 0-dec per the BRMG RT-scale note before wiring.)

### 3.3 `CauseRoyaltyShare` — Polygon (Phase A — **build first**)
The heart. A restricted, dividend-paying ERC-20 for the **backer tranche** of one cause's IP.

- **Custody leg** (Phase B): `mintMirror` / `burnAndRelease` against `CauseShareLocker` — the
  backer tranche is the fraction of RT carved out for backers; the cause keeps the rest of the RT.
- **Payout leg** (Phase A, keeper-driven, works before the bridge exists): `fund(usdc)` takes net
  royalty USDC and applies the **HYBRID SPLIT** (§4):
  1. Up to `recoupRemaining()`: route `backerBps` to the dividend accumulator (accrues pro-rata
     to current holders, follow-the-holder, no snapshot), the rest to the **cause sink**.
  2. Once backers have recouped `recoupCap`: 100% to the cause sink; backer accrual stops.
- **HARD RULES** (from BRMG `CatalogShare`): payout leg takes no protocol cut, no token
  dependency, `claim()` has no fee / no minimum holding, funded USDC is **never** admin-
  withdrawable (`rescue` cannot touch tracked dividend balance or cause-routed funds).
- **Compliance**: holder↔holder transfers gated by `ComplianceRegistry` (ERC-1404), exemptions
  for mint (`from==0`), burn (`to==0`), `MESSENGER_ROLE` (bridge), and protocol operators.

### 3.4 `ComplianceRegistry` — Polygon (Phase A)
KYC/accreditation allowlist, ERC-1404 (`detectTransferRestriction` / `messageForTransferRestriction`).
Per-address bitmask: `KYC | ACCREDITED | US_PERSON | FROZEN`. `requireAccredited` toggle for a
Reg D / Reg A+ restricted phase. Same shape as BRMG; fed by the existing Sumsub KYC pipeline.

### 3.5 Cause sink — integration with PR #5
The cause portion of every `fund()` is forwarded to a configurable `causeSink`:
- default → `StrategicReserve.contribute()` (grows the perpetual endowment principal), or
- → `SplitRouter` (re-split charity-now / reserve), or
- → a direct charity payout address.
`CauseRoyaltyShare` calls a minimal interface so it never hard-depends on a concrete sink.

## 4. Hybrid capped-recoupment math

State per cause: `backerBps` (e.g. 1000 = 10%), `recoupCap` (USDC, = backer capital × multiple,
e.g. 1.25×), `recoupPaid` (cumulative USDC accrued to the backer tranche).

On `fund(amount)`:
```
remaining   = recoupCap - recoupPaid            // 0 once fully recouped
backerCut   = min(amount * backerBps / 10_000, remaining)
causeCut    = amount - backerCut
if (backerCut > 0) { accrueDividend(backerCut); recoupPaid += backerCut; }
if (causeCut  > 0) causeSink.routeCause(causeCut)
```
Invariants: `recoupPaid <= recoupCap` always; after recoupment every wei goes to the cause;
backers can never extract more than `recoupCap`; `causeCut + backerCut == amount` (no dust
stranded). Fuzz these (mirrors the endowment's value-conservation / principal invariants).

## 5. End-to-end loop

1. Charity approved + KYB'd → `CauseIPNFT` minted on Story (PIL attached).
2. Backers (KYC/accredited) fund the launch → receive `CauseRoyaltyShare` (carved RT fraction).
3. Cause-IP licensed (sponsors, merch, AI-training impact datasets) → royalties on Story.
4. Keeper claims → swaps to USDC → bridges to Polygon → `fund()`.
5. `fund()` splits: capped slice to backers (until recouped), the rest → endowment (`contribute`).
6. Endowment yield + post-recoupment royalties fund the cause **forever** (preserve principal,
   spend yield — see endowment doc). C4C governance steers epoch distribution.

## 6. Compliance & gates (counsel-gated, like BRMG deeds)

| Concern | Gate |
|---------|------|
| Backer tranche = security (Howey) | ERC-1404 + `ComplianceRegistry` KYC/accreditation; Reg D 506(c) / Reg A+ framing; off by default, per-cause counsel sign-off. |
| Charity / nonprofit profit-distribution | Capped, finite backer return (not perpetual); cause is primary + permanent beneficiary; structure reviewed per jurisdiction. |
| Charitable solicitation / money transmission | Same posture as BRMG deeds + C4C donations; KYB on the charity entity. |
| Story = own L1 | IP authoritative on Story, keeper-mediated bridge; no trust-minimized value bridge required for royalty USDC. |
| US persons | `US_PERSON` flag honored per offering exemption. |

## 7. Build order

- **Phase A (now):** `ComplianceRegistry` + `CauseRoyaltyShare` payout leg + hybrid capped split
  + cause-sink integration with PR #5 + full tests (incl. recoupment-cap & value-conservation
  fuzz). Keeper-driven `fund()` — **no Story dependency**, fully testable today.
- **Phase B:** Story-side `CauseIPNFT` (IP Asset + PIL + Royalty Module) + `CauseShareLocker`
  bridge + the custody leg (`mintMirror` / `burnAndRelease`) on `CauseRoyaltyShare`.
- **Phase C:** Temporal keepers (royalty-claim → swap → bridge → fund; KYB/KYC sync), Confluent
  events (`c4c.ip.licensed`, `c4c.cause.funded`, `c4c.backer.recouped`), Mongo ledger, Databricks
  surveillance + impact reporting.

## 8. Policy decisions (owner, 2026-06-30) — RESOLVED

All four are per-cause configurable in `CauseRoyaltyShare`; these are the **recommended defaults**
set at deploy time (the contract constants do not change).

1. **`recoupCap` = 1.45× backer capital.** At deploy, `recoupCap = totalBackerCapital × 1.45`
   (return of capital + a capped 45% premium). Once reached, 100% of royalties flow to the cause
   forever.
2. **`backerBps` default = 500 (5% backer / 95% cause).** Cause is the overwhelming primary
   beneficiary of every royalty; backers recoup slowly off the top 5% until the cap. Pairs well
   with the 1.45× cap (modest upside, slow draw → small total diversion from the cause).
3. **Cause sink = the endowment.** Default `causeSink` is `ReserveCauseSink` → `StrategicReserve.contribute()`
   — cause royalties grow perpetual principal ("give once, fund forever") and compound with
   donation inflows.
4. **Secondary market: hold-to-recoup at launch (most secure), with compliant OTC already enabled.**
   We do NOT operate an exchange at launch — that minimizes the securities-trading regulatory
   surface (no unregistered-exchange exposure) while backers are **not** locked: `CauseRoyaltyShare`
   already permits **KYC-gated peer-to-peer (OTC) transfers** via the ERC-1404 `_update` gate, so a
   backer can exit to another compliant wallet. A protocol `RoyaltyShareMarket`-style venue (or a
   NAV-based contract buyback against the capped claim — more secure than a free orderbook) is a
   **later-phase add** if liquidity demand appears. *Recommendation rationale: the capped tranche's
   value decays predictably toward `recoupCap`, so launch liquidity needs are low; ship the secure
   minimum, keep it market-ready.*

### RT scale — RESOLVED
On-chain, RT is mirrored **1:1 as raw units** (BRMG `CatalogShare`/`RoyaltyShareLocker` do the
same; `CauseRoyaltyShare` is 6-dec to match). No decimal conversion in the bridge. The "RT
display = 0 decimals" convention is a story-hub *frontend* thing only.

### On-chain Story integration — keeper/SDK pattern (BRMG-confirmed)
BRMG does NOT import Story core contracts on-chain. The IP-Asset registration, PIL attachment,
and Royalty-Module wiring are done **off-chain via the Story SDK** by the keeper; the on-chain
`CauseIPNFT` stores the resulting pointers (`ipId`, `licenseTermsId`, `royaltyVault`, `rtToken`).
Story 1514 isn't on CCIP, so the bridge is a trusted `MESSENGER_ROLE` keeper (protocol owns both
ends) — same model as `RoyaltyShareLocker`. This keeps Phase B deployable/testable with no Story
dependency; live registration is Phase C keeper work.

### Story L1 addresses (chain 1514) — VERIFIED (2026-06-30, storyprotocol GitHub deploy-out)
Filled into `keepers/config.example.env`. The registration keeper's seam calls
`LicenseAttachmentWorkflows.registerIpAndAttachPILTerms` then reads
`RoyaltyModule.ipRoyaltyVaults(ipId)`.
| Contract | Address |
|----------|---------|
| IPAssetRegistry | `0x77319B4031e6eF1250907aa00018B8B1c67a244b` |
| LicensingModule | `0x04fbd8a2e56dd85CFD5500A4A4DfA955B9f1dE6f` |
| PILicenseTemplate | `0x2E896b0b2Fdb7457499B56AAaA4AE55BCB4Cd316` |
| LicenseAttachmentWorkflows (SPG) | `0xcC2E862bCee5B6036Db0de6E06Ae87e524a79fd8` |
| RegistrationWorkflows | `0xbe39E1C756e921BD25DF86e7AAa31106d1eb0424` |
| RoyaltyModule | `0xD2f60c40fEbccf6311f8B47c4f2Ec6b040400086` |
| RoyaltyPolicyLAP | `0xBe54FB168b3c982b7AaE60dB6CF75Bd8447b390E` |
| WIP (royalty currency) | `0x1514000000000000000000000000000000000000` |
Still to deploy on Story L1: `CauseIPNFT`, `CauseShareLocker`. The Story SDK PIL-encoding seam
remains the one piece to wire (run via the story-mcp-hub venv).

## 9. Phase B status — BUILT (PR pending merge of Phase A #6)
- `CauseIPNFT` (Story L1): soulbound cause-identity NFT + Story pointers + keeper registration
  (`registerCause` / `linkStoryIp` / `linkBackerShare`) + on-chain JSON `tokenURI`.
- `CauseShareLocker` (Story L1): RT custody bridge — `lockShares(ref,...)` / `releaseShares`,
  pooled per `rtToken`, `lockedOf` bounds outflow so no mirror is unbacked.
- `CauseRoyaltyShare` custody leg (Polygon): `mintMirror(ref,to,amount)` (idempotent per ref,
  compliance-gated) + `burnAndRelease(amount, storyRecipient)`.
- Tests: full Story↔Polygon bridge round-trip (lock → mint mirror → burn → release), soulbound
  enforcement, ref idempotency, release bounds. **No Story RPC needed to test.**
- **Deploy pending**: Story L1 RPC/keys + the off-chain SDK registration (Phase C keeper).
