// c4c-verify-api, called only from this server with the shared secret (C4C_VERIFY_SECRET), on behalf of the
// signed-in owner of an application. The browser never calls it directly,
// so nobody can attach a wallet proof or a Sumsub applicant to someone else's application.
export interface VerifyApi {
  /** Records a wallet-ownership signature for an application; `wallet` is the application's own payout wallet. */
  walletProof: (applicationId: string, wallet: string, nonce: string, signature: string) => Promise<{ verified: boolean; error?: string }>;
  kybToken: (applicationId: string) => Promise<{ token: string; applicantId: string }>;
  verification: (applicationId: string) => Promise<any>;
}

export function verifyApi(base: string, secret: string): VerifyApi {
  const call = async (method: "GET" | "POST", path: string, body?: unknown) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", "x-c4c-secret": secret },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j?.error ?? `verify-api ${path} HTTP ${r.status}`), { status: r.status });
    return j;
  };
  return {
    walletProof: (application_id, wallet_address, nonce, signature) =>
      call("POST", "/verify/wallet", { application_id, wallet_address, nonce, signature }).catch((e: any) => ({ verified: false, error: e.message })),
    kybToken: (application_id) => call("POST", "/kyb/token", { application_id }),
    verification: (id) => call("GET", `/verification/${encodeURIComponent(id)}`),
  };
}
