# Charity Ownership Verification — "verify, don't hold" (MongoDB)

**Goal (owner):** verify that an applicant *owns/controls* a charity **without the platform seeing
or storing** its documents or EIN. Two ownerships are proven; only attestations are kept.

**Backend = MongoDB, not Supabase.** The app's Supabase project is Lovable-managed and can't be
deployed to from our side, so per owner directive verification runs on **`c4c-verify-api`** — a
small service on the Atlas-allowlisted VM (pm2), fronted by Cloudflare, storing attestations in
Mongo `c4c.charity_verifications`. **Live:** `https://studio-api.diamondz.one/c4c`.

| Ownership | How it's proven | Stored (Mongo) |
|---|---|---|
| **Payout wallet** | Applicant signs a nonce with the receiving wallet (EIP-191); the service recovers the signer and matches `wallet_address` | `wallet_verified` + `wallet_address` |
| **Charity + rep authority** | **Sumsub KYB** — Sumsub holds the incorporation docs / EIN / registry proof | `kyb_status` + opaque `kyb_applicant_id`. **No documents / EIN.** |

Raw EIN/registration are **not collected** on-platform (the legacy Supabase `registration_number`
column is NOT NULL, so it's filled with a `verified-via-kyb` placeholder).

## Service (`~/c4c-verify-api/app.py`, pm2 `c4c-verify-api`, port 8893)
- `POST /verify/wallet {application_id, wallet_address, nonce, signature}` → recovers the EIP-191
  signer (eth-account), upserts `wallet_verified`. **Self-authenticating** (signature is the proof;
  no secret) — verified live end-to-end.
- `POST /kyb/token {application_id}` → creates a Sumsub *company* applicant + WebSDK token; stores
  `kyb_applicant_id` + `kyb_status='pending'`. (Needs `SUMSUB_KYB_LEVEL` + `SUMSUB_WEBHOOK_SECRET`.)
- `POST /kyb/webhook` → Sumsub HMAC-verified; sets `kyb_status` verified/rejected.
- `GET /verification/{id}` → booleans only (no PII).

Env `~/.c4c-verify.env`: `MONGO_URI` (dedicated Atlas user `c4c_verify_app`, readWrite on `c4c`
only), `MONGO_DB=c4c`, `C4C_VERIFY_SECRET`, `C4C_VERIFY_PORT=8893`, and the `SUMSUB_*` set.

## Frontend (this PR)
`CharityApply`: no EIN/registration fields; the Crypto step connects the payout wallet + signs
`ownershipMessage(nonce)` (`src/lib/verify.ts` — must match the service); on submit it inserts the
application (Supabase, unchanged) and POSTs the signature to `/verify/wallet`. Post-submit,
`SumsubKyb` calls `/kyb/token` and launches the WebSDK. `VITE_C4C_VERIFY_URL` overrides the base.

## To finish (owner)
1. **Sumsub:** enable a **KYB level**; set `SUMSUB_KYB_LEVEL` + `SUMSUB_WEBHOOK_SECRET` in
   `~/.c4c-verify.env` (app token/secret already pulled from `~/.sumsub.env`); `pm2 restart
   c4c-verify-api`. Point the Sumsub webhook at `https://studio-api.diamondz.one/c4c/kyb/webhook`.
2. **Merge this PR** — wallet verification already works live; KYB activates once step 1 is done.
3. Optionally gate `/admin` approval on `getVerification(id).verified` and add rate-limiting to the
   public endpoints. Income-reporting obligations remain CPA/counsel.
