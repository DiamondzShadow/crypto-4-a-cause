// c4c-api entry point. Env (~/.c4c-api.env, loaded by pm2): MONGO_URI, MONGO_DB (c4c), C4C_API_PORT (8899),
// C4C_ADMIN_EMAILS (comma list, made admins on sign-up/sign-in), C4C_ORIGINS (comma list, default the two crypto4ac.com origins), C4C_VERIFY_INTERNAL (c4c-verify-api base,
// default http://127.0.0.1:8893), UNIBLOCK_API_KEY or RPC_137, MIN_CONFIRMATIONS, C4C_BTC_ROUTER + C4C_KEEPER_KEY (Bitcoin donations on Base),
// BOB_GATEWAY_KEY (optional), C4C_BTC_RELAY_XPRV (exchange relay, optional), C4C_BTC_COSIGNER_XPRV + C4C_BTC_TREASURY_ADDRESS
// (charity Bitcoin vaults, optional), C4C_RESEND_API_KEY + C4C_NOTIFY_FROM (alert emails, optional), C4C_VERIFY_SECRET
// (c4c-verify-api's shared secret: wallet proofs and KYB go through this server), C4C_CHARITY_CLAIMS,
// C4C_DATA_DIR (IRS Publication 78 file, default ~/c4c-data).
import { MongoClient } from "mongodb";
import { createApp, ensureIndexes } from "./app";
import { sweep } from "./donations";
import { btcPaidTo, relayLeftovers, setCharityOnBase, sweepBtc, syncApprovedCharities } from "./btc";
import { churchRenewals } from "./charityRoutes";
import { alertNewDonations, sendPendingAlertEmails } from "./alerts";
import { scanClaimFees } from "./claimFees";
import { vaultLateGifts, vaultReminders } from "./btcVault";
import { usdcClaimReminders } from "./claims";
import { verifyApi } from "./verifyClient";
import { irsReady, _resetIndex } from "./irs";

const mongo = new MongoClient(process.env.MONGO_URI!, { serverSelectionTimeoutMS: 10_000 });
await mongo.connect();
const db = mongo.db(process.env.MONGO_DB ?? "c4c");
await ensureIndexes(db);

const verifyBase = (process.env.C4C_VERIFY_INTERNAL ?? "http://127.0.0.1:8893").replace(/\/+$/, "");
const app = createApp({
  db,
  origins: (process.env.C4C_ORIGINS ?? "https://crypto4ac.com,https://www.crypto4ac.com").split(",").map((s) => s.trim()).filter(Boolean),
  secureCookie: process.env.C4C_INSECURE_COOKIE !== "1",
  adminEmails: (process.env.C4C_ADMIN_EMAILS ?? "").split(","),
  verification: async (id) => {
    const r = await fetch(`${verifyBase}/verification/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10_000) });
    return r.ok ? ((await r.json()) as { verified: boolean }) : null;
  },
  verifyApi: process.env.C4C_VERIFY_SECRET ? verifyApi(verifyBase, process.env.C4C_VERIFY_SECRET) : undefined,
  churchRoute: process.env.C4C_CHURCH_ROUTE === "1",
});
if (!process.env.C4C_VERIFY_SECRET) console.error("C4C_VERIFY_SECRET is not set: wallet proofs and KYB are off");


// IRS Publication 78, refreshed weekly in a separate process (building the index takes ~500 MB for a moment).
const refreshIrs = () => {
  const proc = Bun.spawn(["bun", new URL("../scripts/irs-refresh.ts", import.meta.url).pathname], { stdout: "inherit", stderr: "inherit", env: process.env });
  void proc.exited.then((code) => { if (code === 0) _resetIndex(); else console.error(`irs-refresh exited ${code}`); });
};
if (!irsReady()) refreshIrs();
setInterval(refreshIrs, 24 * 3_600_000); // the script itself skips the download while the file is under a week old

// Pending donations are re-checked every minute (the request that records one also checks it right away).
let sweeping = false;
setInterval(async () => {
  if (sweeping) return;
  sweeping = true;
  try { await sweep(db); } catch (e: any) { console.error("sweep:", e?.message ?? e); } finally { sweeping = false; }
}, 60_000);

// Bitcoin donation orders are moved along every minute; approved charities are verified on Base at start.
let sweepingBtc = false;
setInterval(async () => {
  if (sweepingBtc) return;
  sweepingBtc = true;
  try { await sweepBtc(db); } catch (e: any) { console.error("sweepBtc:", e?.message ?? e); } finally { sweepingBtc = false; }
}, 60_000);
// USDC claims: the fee each claim paid, read from CharityClaims' Claimed events, every five minutes.
let scanningClaims = false;
const scanClaims = async () => {
  if (scanningClaims) return;
  scanningClaims = true;
  try { const n = await scanClaimFees(db); if (n) console.log(`recorded ${n} claim fee(s)`); } catch (e: any) { console.error("claim fees:", e?.message ?? e); } finally { scanningClaims = false; }
};
void scanClaims();
setInterval(scanClaims, 5 * 60_000);
// Charity alerts: new donations every minute (then emailed, when email is set up); vault reminders hourly.
let alerting = false;
setInterval(async () => {
  if (alerting) return;
  alerting = true;
  try {
    await alertNewDonations(db);
    await sendPendingAlertEmails(db);
  } catch (e: any) { console.error("alerts:", e?.message ?? e); } finally { alerting = false; }
}, 60_000);
setInterval(() => {
  void vaultReminders(db).catch((e) => console.error("vaultReminders:", e?.message ?? e));
  void usdcClaimReminders(db).catch((e) => console.error("usdcClaimReminders:", e?.message ?? e));
  void relayLeftovers(db).catch((e) => console.error("relayLeftovers:", e?.message ?? e));
  void vaultLateGifts(db, "", btcPaidTo).catch((e) => console.error("vaultLateGifts:", e?.message ?? e));
  void churchRenewals(db, "", Date.now(), (w) => setCharityOnBase(w, false)).catch((e) => console.error("churchRenewals:", e?.message ?? e));
}, 3_600_000);
void syncApprovedCharities(db).then((n) => n && console.log(`verified ${n} charities on Base`)).catch((e) => console.error("syncApprovedCharities:", e?.message ?? e));

const port = Number(process.env.C4C_API_PORT ?? 8899);
Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch });
console.log(`c4c-api on 127.0.0.1:${port} (db=${db.databaseName})`);
