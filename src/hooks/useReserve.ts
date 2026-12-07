import { useQuery } from "@tanstack/react-query";
import type { ReserveSnapshot } from "@/lib/reserve";


/**
 * Live read of the on-chain StrategicReserve (Polygon). Returns the react-query result;
 * `data` is null when thirdweb isn't configured or the corpus can't be read. Cached for
 * 60s, refetched every 2 min. Consumers must handle `data == null` and `data.isEmpty`.
 */
export function useReserve() {
  return useQuery<ReserveSnapshot | null>({
    queryKey: ["strategic-reserve"],
    // Read through thirdweb, so that code loads after the page is up rather than with it.
    queryFn: async ({ signal }) => (await import("@/lib/reserve")).getReserveSnapshot(signal),
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 1,
  });
}
