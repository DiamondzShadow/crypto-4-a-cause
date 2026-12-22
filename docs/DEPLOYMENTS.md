# C4C — Mainnet deployments

Deployed 2026-06-30. Admin/custody = BRMG Safe `0xdF46A5083C01C82b2e70fF97E9cf27fC80000851`
(1-of-1, owner = deployer `0xC5D133296E17BA25DF0409a6C31607bf3B78e3e3`). Keeper EOA
`0x1D941A735cD187dC8d60e266D8C9858AF15d3F56`.

## Polygon (137)

| Contract | Address | Notes |
|----------|---------|-------|
| StrategicReserve | `0x49bcc65527d6966F3D83848CF6aeB899Fe47f93e` | asset = native USDC; admin=Safe (deployer renounced), KEEPER→keeper, DISTRIBUTOR→Safe |
| ERC4626YieldAdapter (Compound USDC / Morpho) | `0xeb7d66d5F3576D3534E0B6660A73Cc72bb2C61A5` | sink registered; wraps Morpho vault `0x781FB7F6…` |
| ComplianceRegistry | `0xD33DBb5811a413e17961DfC1Bc1ec447297983f3` | admin=Safe; grant COMPLIANCE_ROLE to the KYC keeper (Safe tx, pending) |
| ReserveCauseSink | `0xb9F3fc7158eb2BAC3FE34691f9e638a06057bEE7` | sweeps cause USDC → StrategicReserve.contribute() |
| C4C DodoAdapter (ShadowzDex) | `0xD7Bf7D152e4E5208735e9De61AA8c45323ce64ca` | C4C pool `0x958bAd29…` allowlisted; venue `C4C_CURVE` set on IntentRouter `0x7949D0dcf52c472956d22E74275061f9B93cA0b7` |

**External refs (Polygon):** C4C `0x8Fd0195469b51a935dC3C48617ced6B400E38C9C` · native USDC
`0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359` · Morpho Compound USDC vault `0x781FB7F6d845E3bE129289833b04d43Aa8558c42`
· C4C/USDC.e DODO DPP `0x958bAd29Ca4D03Faa13a5FF2Ca11891bE3FEF5d2`.

**C4C on ShadowzDex is LIVE:** adapter deployed + pool allowlisted + `setVenue(C4C_CURVE)` (tx
`0xb3360271aa4298248b9d279a482c3f8d6ad374bcbc25471da10ceb0acb7d3b05`) + prod attestor signs
`C4C_CURVE` quotes (oracle check off for C4C) + gateway token/venue merged. Verified: a live
C4C_CURVE quote returns a signed intent; BRMG_CURVE unaffected.

## Grant Governance (Polygon 137) — DEPLOYED 2026-07-01

DAO votes epoch grant allocation across pre-vetted charities. Quadratic + capped + identity-gated
voting. See docs/GOVERNANCE-DESIGN.md. Deployer `0xC5D1…e3e3` renounced all admin → Safe/Timelock.

| Contract | Address | Notes |
|----------|---------|-------|
| GrantGovernor | `0x0B0AEAb7177B4001568Cc3737E4648e9a04bE65D` | votes = real C4C; identityRegistry = ComplianceRegistry `0xD33D…983d`; quorum 1e12 sqrt-units; voteCap 3162277660168 (~10M C4C); votingDelay ~1d / period ~5d / threshold 0 |
| GrantPool | `0xDD1a5dc28eB0Be7fCA13fF31D650C0C2e6197A52` | asset = native USDC; SPENDER_ROLE → EpochDistributor; admin = Safe |
| EpochDistributor | `0x7A68532440236D9506F91e89086d9557332316A8` | EXECUTOR_ROLE = Timelock; CURATOR/admin = Safe |
| Timelock (2d) | `0x850CFD376a719Bb0bFA832d150902B75360269e3` | PROPOSER/CANCELLER = Governor; EXECUTOR = anyone; admin renounced by deployer |

**Verified on-chain:** gov.token=C4C, gov.identityRegistry=ComplianceRegistry, pool.asset=USDC,
SPENDER→dist, EXEC→timelock, PROPOSER→gov, deployer admin renounced on pool + timelock.
**Post-deploy (Safe, per epoch):** fund the pool (fees/yield/royalties), `setEligible(charity)`.
Voters must be KYC-verified (`ComplianceRegistry.canHold`) to cast a vote.

## Story L1 (1514)

| Contract | Address | Notes |
|----------|---------|-------|
| CauseIPNFT | `0xBA647315C5A3E7470e98D00A4B2d1e94a4b2e571` | admin=keeper (migrate to a Story Safe later); KEEPER_ROLE→keeper |
| CauseShareLocker | `0x014725AdA7C9284A2c76E4eB4a3EC13425D8f7FD` | admin=keeper; MESSENGER_ROLE→keeper |

Story periphery (registration target) recorded in `keepers/config.example.env`.

## NOT deployed (intentional)

- **`CauseRoyaltyShare`** — deployed **per cause** at launch (needs the cause's backer capital to set
  `recoupCap = capital × 1.45`, `backerBps = 500`, `causeSink = ReserveCauseSink`). No cause onboarded yet.

## Remaining wiring (post-deploy)

- ComplianceRegistry: Safe grants `COMPLIANCE_ROLE` to the KYC keeper (Sumsub pipeline).
- Story SDK PIL seam (`registerIpAndAttachPILTerms`) — wire via story-mcp-hub venv before first cause registration.
- deBridge WIP→USDC seam in `cause_royalty_loop.py` — wire before the first royalty claim.
- Fund the keeper with more $IP on Story before heavy registration activity (~0.30 IP now).
- Migrate Story CauseIPNFT/CauseShareLocker admin from the keeper EOA to a Story-side Safe.

## CharityClaims — Arbitrum One (2026-12-06)

| Contract | Address |
|---|---|
| CharityClaims | `0x1AC1890FBe14C3d923f77BFc58824Fa1593f0E1e` |

Deploy tx `0xe4440efb204f945f0c2d21977fcd72eb21cae47b9c6e58e524a246a2ff94599e`, Sourcify exact match. Native USDC
`0xaf88d065e77c8cC2239327C5EDb3A432268e5831`; admin and treasury = Arbitrum Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363`
(the deployer holds no role); fee 250 bps, 200 bps for a charity with 1,000,000 C4C in a running C4CLock lock
(`0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8`); Chainalysis sanctions oracle `0x40C57923924B5c5c5455c48D93317139ADDaC8fb`.
Gasless claims are submitted by the keeper `0x03561A5F746EdEAc1f91c35F281Bb9A238661d5d` (funded with 0.0003 ETH,
tx `0xd583263006c513f0e3578f741a1a40c1a817b81c834eae0ed4ae9f4ded210cff`). API env: `C4C_CHARITY_CLAIMS`.

## Private gifts — Arbitrum One (2026-12-22)

| Contract | Address |
|---|---|
| PrivateGifts | `0xF8FdE3050f22C501CA902F838fa6128B256903EC` |

Deploy tx `0xf9fd383faa1aa53ea819439cd31425bfa3746bd478c6ee5b5d30346fd49d1713`, Sourcify exact match and Arbiscan verified.
Gives into CharityClaims `0x1AC1890FBe14C3d923f77BFc58824Fa1593f0E1e` as the donor of record, so no donor wallet is linked to
a gift paid from a shielded AnomaPay balance. Fallback charity (gifts unclaimed after 365 + 30 days, and stray USDC) =
Arbitrum Safe `0x6052C6559eD5e5CbE74Ac0D42205Ad4A1CFBEd43` (2-of-2). No owner or admin role.

## Grant governance and endowment — Arbitrum One (2026-12-06)

Moved off Polygon. Votes = locked C4C in C4CLock `0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8` (timestamp clock).
All administered by the Arbitrum Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363`; the deployer holds no role. All
Sourcify exact matches. Deployed from block 530896125 by `script/DeployGovernanceArbitrum.s.sol`.

| Contract | Address | Notes |
|---|---|---|
| ComplianceRegistry | `0x65cBf89494FfaDdB1f5613527AC4FeaA93894973` | voter identity gate; admin = Safe; COMPLIANCE_ROLE not granted yet |
| StrategicReserve | `0xA7Be81eB6e8Ce363D73387d1898A6cC3e2d2488D` | endowment, asset = Arbitrum USDC; admin = Safe; no sink yet (Safe `addSink`) |
| GrantPool | `0x826FFA3BB6ef096d7c1fDbdfB8CB37fa8184269c` | grant USDC; SPENDER = EpochDistributor; admin = Safe |
| Timelock | `0x50f4e0224CD67bD195e7352B34Bfb29ddDc017a5` | 2 days; PROPOSER/CANCELLER = Governor; EXECUTOR = anyone; deployer admin renounced |
| GrantGovernor | `0xe0EB347fEE62c27D6a003036749CF30313EF1ebb` | 1-day delay, 5-day vote (seconds), quorum 1e12 sqrt units, per-voter cap 3162277660168 |
| EpochDistributor | `0x2aAA3F5Fa2dE42015B107f5C8Dc17a969773dBFC` | EXECUTOR = Timelock; admin + CURATOR = Safe (`setEligible`) |

## Plain grant voting — Arbitrum One (2026-12-06, replaces the quadratic stack above)

Owner chose plain token voting with no identity check. Locked C4C (C4CLock lock power) votes one for one; the
treasury Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` can neither vote nor propose (`nonVoter`). The quadratic,
identity-gated GrantGovernor / GrantPool / EpochDistributor / Timelock deployed earlier the same day were never funded
or used and are retired; the ComplianceRegistry is no longer read by voting. The StrategicReserve endowment is unchanged.
All Sourcify exact matches; deployer holds no role. Deployed from block 530907559 by `script/DeployPlainVotingArbitrum.s.sol`.

| Contract | Address | Notes |
|---|---|---|
| C4CGrantGovernor | `0x0fed52063C876eB70219E58Ab6C6578bF3d0ee84` | votes = C4CLock; 1-day delay, 5-day vote; quorum 1,000,000 lock power; nonVoter = treasury Safe |
| GrantPool | `0xb476C75a30Fa022d993376BCF96855bdf3886d0E` | Arbitrum USDC; SPENDER = EpochDistributor; admin = Safe |
| Timelock | `0xe021a9b8C9939a32D7979cF05eB010AC38224334` | 2 days; PROPOSER/CANCELLER = governor; EXECUTOR = anyone; deployer admin renounced |
| EpochDistributor | `0xF71372dD4b54C755a96cA49b7aB8D95c80671265` | EXECUTOR = Timelock; admin + CURATOR = Safe |
