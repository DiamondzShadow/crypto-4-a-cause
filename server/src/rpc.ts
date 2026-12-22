// Every EVM RPC call from the server goes through this order (owner rule): Alchemy first (ALCHEMY_API_KEY), then
// Uniblock (UNIBLOCK_API_KEY), then the chain's public endpoint. An explicit RPC_<chainId> override goes in front.
// A call moves to the next endpoint when one is down, rate-limited, or refuses the request (for example Alchemy's
// free tier allows only 10-block log queries); an answer about the chain itself (a revert, a bad transaction) is
// final and is not retried elsewhere.
import { fallback, http, type Transport } from "viem";

const ALCHEMY: Record<number, string> = { 137: "polygon-mainnet", 42161: "arb-mainnet", 8453: "base-mainnet" };
const PUBLIC: Record<number, string> = { 137: "https://polygon-rpc.com", 42161: "https://arb1.arbitrum.io/rpc", 8453: "https://mainnet.base.org" };

/** The endpoints for a chain, in the order they're tried. */
export function rpcUrls(chainId: number): string[] {
  const out: string[] = [];
  const override = process.env[`RPC_${chainId}`];
  if (override) out.push(override);
  const alchemy = process.env.ALCHEMY_API_KEY;
  if (alchemy && ALCHEMY[chainId]) out.push(`https://${ALCHEMY[chainId]}.g.alchemy.com/v2/${alchemy}`);
  const uni = process.env.UNIBLOCK_API_KEY;
  if (uni) out.push(`https://api.uniblock.dev/uni/v1/json-rpc?chainId=${chainId}&apiKey=${encodeURIComponent(uni)}`);
  if (PUBLIC[chainId]) out.push(PUBLIC[chainId]);
  return [...new Set(out)];
}

/** Errors that say "try another endpoint" rather than something about the chain. */
const PROVIDER_LIMIT = /rate|limit|exceed|too many|range|tier|capacity|unsupported|not supported|not available|timeout|unauthori[sz]ed|forbidden|whitelist|disabled/i;

/** One JSON-RPC call, tried on each endpoint in order until one answers. */
export async function rpcCall<T>(chainId: number, method: string, params: unknown[], urls = rpcUrls(chainId)): Promise<T> {
  let last: unknown = new Error(`no RPC endpoint for chain ${chainId}`);
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) { last = new Error(`RPC ${method} HTTP ${res.status}`); continue; }
      const j: any = await res.json();
      if (j?.error) {
        const msg = String(j.error.message ?? j.error);
        if (PROVIDER_LIMIT.test(msg) || j.error.code === -32005 || j.error.code === 429) { last = new Error(`${method}: ${msg}`); continue; }
        throw Object.assign(new Error(`${method}: ${msg}`), { final: true });
      }
      return j.result as T;
    } catch (e: any) {
      if (e?.final) throw e;
      last = e;
    }
  }
  throw last;
}

/** A viem transport over the same endpoints, in the same order. */
export const rpcTransport = (chainId: number): Transport =>
  fallback(rpcUrls(chainId).map((u) => http(u, { timeout: 15_000 })), { rank: false, retryCount: 1 });
