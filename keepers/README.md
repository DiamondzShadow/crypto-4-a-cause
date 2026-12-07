# C4C Phase C — off-chain keepers

Vendor-native keepers that operate the cause-IP + endowment system on-chain. **Python + Temporal +
web3.py**, matching the BRMG keeper fleet. Everything **DRY-RUN by default**; `--execute` requires
`CAUSE_KEEPER_KEY`. Nothing is live until the contracts are deployed and addresses are filled in.

> Phase C of [`docs/CAUSE-IP-DESIGN.md`](../docs/CAUSE-IP-DESIGN.md). Builds on the Phase A
> endowment (PR #6) and Phase B Story bridge (PR #8), both merged to `main`.

## The keepers

| File | Chain(s) | Role | Schedule |
|------|----------|------|----------|
| `cause_register.py` | Story | Onboard a KYB'd charity: mint `CauseIPNFT` → register Story IP Asset + PIL → `linkStoryIp`/`linkBackerShare` | triggered |
| `cause_bridge.py` | Story↔Polygon | `MESSENGER_ROLE`: `SharesLocked`→`mintMirror`; `BurnAndRelease`→`releaseShares` (1:1) | every 5 min |
| `cause_royalty_loop.py` | Story→Polygon | Claim royalties → WIP→USDC bridge → `CauseRoyaltyShare.fund()` (hybrid capped split) | daily |
| `cause_endowment.py` | Polygon | `ReserveCauseSink.sweep()` → endowment principal + NAV report | daily |

Shared: `common.py` (web3/env/dry-run-tx/ledger/Mongo), `abis.py` (minimal ABIs), `events.py`
(Confluent `c4c.*` topics), `registry.py` (per-cause registry, Mongo `causes` ⇢ local json),
`temporal_cause.py` (workflows/activities/schedules).

## The loop

```
charity approved+KYB ─cause_register─► CauseIPNFT + Story IP Asset (PIL + Royalty vault/RT)
backer RT carved+locked ─cause_bridge─► CauseRoyaltyShare mirror minted 1:1 on Polygon
licensing royalties (Story) ─cause_royalty_loop─► claim WIP → USDC → fund(): backerBps→holders
                                                  (capped @ recoupCap), rest → cause sink
cause sink USDC ─cause_endowment─► StrategicReserve.contribute() (perpetual principal)
backer exits ─cause_bridge─► burnAndRelease → releaseShares (RT back on Story)
```

## Setup

```bash
pip install -r requirements.txt
cp config.example.env ~/.c4c-keepers.env   # fill in addresses after deploy
python test_keepers.py                      # offline sanity (no chain needed)
```
Temporal Cloud creds: `~/.temporal-cloud.env`. Confluent: `~/.confluent.env`. Mongo: `MONGO_URI`.
(Reuses the BRMG clusters; new `c4c-keepers` task queue + `c4c.*` topics + `c4c` Mongo db.)

## Run

```bash
python cause_bridge.py                       # dry-run
python cause_royalty_loop.py --execute       # live (needs key + FUNDER_ROLE)
python temporal_cause.py worker              # durable worker
python temporal_cause.py trigger bridge      # one run via Temporal
python temporal_cause.py schedule            # create recurring schedules
```

## Deploy / wiring checklist (before live)

1. **Deploy contracts** (testnet first: Story Aeneid + Polygon Amoy): `StrategicReserve`,
   `ReserveCauseSink`, `ComplianceRegistry`, per-cause `CauseRoyaltyShare`; Story:
   `CauseIPNFT`, `CauseShareLocker`. Fill addresses in `~/.c4c-keepers.env`.
2. **Grant roles** to the keeper wallet **`0x1D941A735cD187dC8d60e266D8C9858AF15d3F56`** (the
   existing shared keeper EOA, = `SHARE_BRIDGE_KEEPER_KEY`): `MESSENGER_ROLE` (locker + share),
   `FUNDER_ROLE`, `KEEPER_ROLE` (CauseIPNFT), `CONFIG_ROLE` as needed. Admin/custody roles go to
   the Safe `0xdF46A5083C01C82b2e70fF97E9cf27fC80000851`, not an EOA. Fund the keeper on both
   chains for gas (deployer EOA `0xC5D1…e3e3`). For mainnet, provision a dedicated C4C key.
3. **Fill Story periphery addresses** (`STORY_IP_ASSET_REGISTRY`, `STORY_PIL_TEMPLATE`,
   `STORY_LICENSE_ATTACH_WORKFLOWS`, …) from Story's deployment docs.
4. **Integration seams — both WIRED:**
   - ✅ `cause_register._register_ip_and_pil` — Story SDK (`register_commercial_remix_pil` →
     `IPAsset.register` → `attach_license_terms` → mint 1 license token to deploy the vault →
     `linkStoryIp`). Run this keeper from the `story-mcp-hub` venv (it has the SDK). Proven on the
     C4C Fund genesis cause.
   - ✅ `cause_royalty_loop._bridge_wip_to_usdc` — deBridge DLN (Story WIP → Polygon native USDC,
     delivered to the keeper; pattern: BRMG `buy_ip_debridge.py`). Async — `_fund` then funds from
     the keeper's actual Polygon USDC balance. Needs the keeper funded with a little $IP for the
     deBridge `fixFee`.
5. **Per-cause policy** (owner-locked, `CAUSE-IP-DESIGN.md` §8): `recoupCap = capital × 1.45`,
   `backerBps = 500`, cause sink = `ReserveCauseSink`→endowment.
6. **Counsel sign-off** before mainnet — the backer tranche is a security.

## Design notes

- **Idempotency**: every action is guarded by an on-chain check (`mirrorMinted`, `tokenOfCause`)
  AND a local JSON ledger (`ledgers/`), so re-runs are safe — same as BRMG.
- **Royalty attribution (confirm before mainnet)**: a backer's return is the **capped dividend
  stream** from `fund()`; the carved RT held via the bridge is the **redemption/exit** path
  (`burnAndRelease` forfeits future dividends). This avoids double-counting royalties. Confirm with
  owner/counsel.
- **Both integration seams are wired** (Story SDK registration + deBridge WIP→USDC); only live
  infra creds + funding remain. Keepers are dry-run-complete and
  offline-tested (`test_keepers.py`).
