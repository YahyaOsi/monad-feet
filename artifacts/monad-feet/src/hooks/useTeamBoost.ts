import { useQuery } from "@tanstack/react-query";
import { useUser } from "@/context/UserContext";

export interface TeamBoostStatus {
  active: boolean;
  userId?: number;
  username?: string | null;
  campaignKey?: string;
  invitationRewardPoints?: number;
  accountWideBonusPercent?: number;
  checkinBonusStart?: number;
  checkinBonusCap?: number;
  nextCheckinConsecutiveDay?: number;
  nextCheckinBonusPoints?: number;
  checkedInToday?: boolean;
  extraInviteCodes?: number;
  activatedAt?: string;
  expiresAt?: string;
}

export function getTeamBoostQueryKey(userId?: number | null) {
  return ["/api/team-boost/me", userId ?? "signed-out"] as const;
}

async function fetchTeamBoost(): Promise<TeamBoostStatus> {
  const base = import.meta.env.BASE_URL || "/";
  const url = `${base.endsWith("/") ? base : `${base}/`}api/team-boost/me`;
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) return { active: false };
  return (await res.json()) as TeamBoostStatus;
}

/**
 * Reads the authenticated account's server-configured Team Member Boost status.
 * Returns null for regular users, signed-out visitors, or after server expiration.
 */
export function useTeamBoost(): TeamBoostStatus | null {
  const { user } = useUser();
  const { data } = useQuery({
    queryKey: getTeamBoostQueryKey(user?.id),
    queryFn: fetchTeamBoost,
    enabled: !!user?.id,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  if (!data?.active || !data.expiresAt) return null;
  const expiresMs = Date.parse(data.expiresAt);
  if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) return null;
  return data;
}

export function applyBoostPercent(basePoints: number, bonusPercent: number) {
  const bonusPoints = Math.round((basePoints * bonusPercent) / 100);
  return {
    basePoints,
    bonusPoints,
    totalPoints: basePoints + bonusPoints,
  };
}
