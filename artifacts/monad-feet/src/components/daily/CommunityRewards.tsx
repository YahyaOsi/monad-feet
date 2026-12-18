import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetXRewards, useClaimXReward, getGetXRewardsQueryKey, getGetStreakQueryKey } from "@workspace/api-client-react";
import { ExternalLink, Check, Info } from "lucide-react";
import { SiX } from "react-icons/si";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TeamBoostBadge } from "@/components/TeamBoostBadge";
import { useTeamBoost, applyBoostPercent } from "@/hooks/useTeamBoost";

const TASKS = [
  { id: "follow", title: "Follow @mofeetapp", href: "https://x.com/intent/follow?screen_name=mofeetapp" },
  { id: "like", title: "Like a @mofeetapp post", href: "https://x.com/mofeetapp" },
  { id: "comment", title: "Comment on a @mofeetapp post", href: "https://x.com/mofeetapp" },
  { id: "notifications", title: "Turn on @mofeetapp notifications", href: "https://x.com/mofeetapp" },
  { id: "post_x", title: "Write a post about @mofeetapp", href: "https://x.com/intent/tweet?text=" + encodeURIComponent("I'm earning rewards and building my streak with @mofeetapp.") },
] as const;

/** Existing account reward claims, moved from the wallet community section. */
export function CommunityRewards() {
  const teamBoost = useTeamBoost();
  const bonusPct = teamBoost?.accountWideBonusPercent ?? 0;
  const { data, isLoading, error } = useGetXRewards({ query: { queryKey: getGetXRewardsQueryKey(), refetchInterval: 60_000 } });
  const claim = useClaimXReward();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<string | null>(null);
  const [claimError, setClaimError] = useState("");
  const [lastReward, setLastReward] = useState("");
  const submit = async (id: typeof TASKS[number]["id"]) => {
    setPending(id);
    setClaimError("");
    try {
      const result = await claim.mutateAsync({ task: id });
      setLastReward(result.claimed ? `Earned ${result.points} points.` : "Already claimed.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetXRewardsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetStreakQueryKey() }),
      ]);
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : "Claim failed. Please try again.");
    } finally {
      setPending(null);
    }
  };
  return <Card className="relative rounded-2xl">
    <CardHeader>
      <div className="flex items-start justify-between gap-2">
        <CardTitle className="flex items-center gap-2"><SiX className="h-4 w-4" /> Community on X</CardTitle>
        {teamBoost && bonusPct > 0 && <TeamBoostBadge testId="badge-team-boost-x" />}
      </div>
      <CardDescription>Self report completed actions to earn points. X activity is not verified.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Follow, like, comment and notifications: 5 points each, once per account. Write a post: 10 points once per UTC day. X tasks give points only, not invite codes. Resets at 00:00 UTC.
        {teamBoost && bonusPct > 0 ? ` Team Boost adds +${bonusPct}% points through Dec 29, 2026 UTC.` : ""}
      </p>
      {isLoading && <p className="text-sm">Loading rewards…</p>}
      {error && <p role="alert" className="text-sm text-destructive">Could not load reward status: {error instanceof Error ? error.message : "Unknown error"}</p>}
      {data && <p className="text-xs text-muted-foreground">Current UTC day: {data.utcDay}</p>}
      {data && <ul className="space-y-2">{TASKS.map(t => {
        const done = t.id === "post_x" ? data.postClaimedToday : !!data.lifetime[t.id];
        const basePoints = t.id === "post_x" ? 10 : 5;
        const boosted = teamBoost && bonusPct > 0 ? applyBoostPercent(basePoints, bonusPct) : null;
        return <li key={t.id} className="relative flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
          <div className="min-w-0 space-y-0.5">
            <span className="text-sm font-medium flex flex-wrap items-center gap-2">
              {done && <Check className="h-4 w-4 text-green-600" />}
              {t.title}
              <span className="text-muted-foreground">+{boosted ? boosted.totalPoints : basePoints} points</span>
            </span>
            {boosted && (
              <p className="text-[11px] text-amber-800 dark:text-amber-200">
                Normal: {boosted.basePoints} pts · Team bonus: +{boosted.bonusPoints} pts · Total: {boosted.totalPoints} pts
              </p>
            )}
          </div>
          <span className="flex items-center gap-2">
            {boosted && <TeamBoostBadge className="text-[9px] px-2 py-0" testId={`badge-team-boost-x-${t.id}`} />}
            <a href={t.href} target="_blank" rel="noopener noreferrer" className="text-xs underline inline-flex items-center gap-1" data-testid={`link-x-${t.id}`}>Open X <ExternalLink className="h-3 w-3" /></a>
            <Button size="sm" variant={done ? "secondary" : "default"} disabled={done || !!pending} onClick={() => void submit(t.id)} data-testid={`button-claim-x-${t.id}`}>{done ? "Claimed" : pending === t.id ? "Claiming…" : "Claim the points"}</Button>
          </span>
        </li>;
      })}</ul>}
      {lastReward && <p role="status" className="text-sm text-green-700">{lastReward}</p>}
      {claimError && <p role="alert" className="text-sm text-destructive">{claimError}</p>}
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="h-3.5 w-3.5 shrink-0" /> Clicking Open X does not claim a reward. Only confirm after doing the action. Rewards are stored on your account.</p>
    </CardContent>
  </Card>;
}