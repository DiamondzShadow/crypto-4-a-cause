import { useQuery } from "@tanstack/react-query";
import {
  getGovSnapshot,
  getVotingPower,
  getLatestProposal,
  governanceConfigured,
  type GovSnapshot,
  type VotingPower,
  type ActiveProposal,
} from "@/lib/governance";

export function useGovSnapshot() {
  return useQuery<GovSnapshot | null>({
    queryKey: ["gov-snapshot"],
    queryFn: () => getGovSnapshot(),
    enabled: governanceConfigured,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useVotingPower(account?: string) {
  return useQuery<VotingPower | null>({
    queryKey: ["gov-power", account],
    queryFn: () => getVotingPower(account),
    enabled: governanceConfigured && !!account,
    staleTime: 30_000,
  });
}

export function useLatestProposal(account?: string) {
  return useQuery<ActiveProposal | null>({
    queryKey: ["gov-proposal", account],
    queryFn: () => getLatestProposal(account),
    enabled: governanceConfigured,
    staleTime: 20_000,
    refetchInterval: 30_000,
  });
}

