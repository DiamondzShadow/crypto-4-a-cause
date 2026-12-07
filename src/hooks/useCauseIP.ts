import { useQuery } from "@tanstack/react-query";
import { getCauseIPSnapshot, type CauseIPSnapshot } from "@/lib/storyIp";
import { thirdwebConfigured } from "@/lib/c4c";

/**
 * Live read of the CauseIPNFT registry on Story L1. `data` is null when thirdweb isn't
 * configured. Cached 5 min (Story IP registrations change rarely).
 */
export function useCauseIP() {
  return useQuery<CauseIPSnapshot | null>({
    queryKey: ["cause-ip"],
    queryFn: () => getCauseIPSnapshot(),
    enabled: thirdwebConfigured,
    staleTime: 300_000,
    retry: 1,
  });
}
