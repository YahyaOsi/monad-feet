import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetDailyDrop, useGetDailyDropStatus, useCompleteDailyDrop,
  getGetDailyDropQueryKey, getGetDailyDropStatusQueryKey,
  type DailyDropItem,
} from "@workspace/api-client-react";
import { CalendarCheck, CheckCircle2, Clock, Flame, Loader2, RefreshCw, Shield, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/context/UserContext";
import { useToast } from "@/hooks/use-toast";

const SHIELD_EVERY = 7;

function untilLabel(target?: string) {
  if (!target) return "";
  const ms = Date.parse(target) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "soon";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Free daily discovery ritual. Shields are earned only by verified check in days. */
export function DailyDrop({ promptLogin, showCheckinLink = true }: { promptLogin?: () => void; showCheckinLink?: boolean }) {
  const { user } = useUser();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const wallet = user?.walletAddress?.toLowerCase() ?? "guest";
  const drop = useGetDailyDrop({
    query: { queryKey: getGetDailyDropQueryKey(), refetchInterval: 60_000, refetchOnWindowFocus: true },
    request: { credentials: "omit" },
  });
  const status = useGetDailyDropStatus({
    query: { queryKey: [...getGetDailyDropStatusQueryKey(), wallet], enabled: !!user,
      refetchInterval: 60_000, refetchOnWindowFocus: true },
    request: { credentials: "include" },
  });
  const complete = useCompleteDailyDrop({ request: { credentials: "include" } });
  const [selected, setSelected] = useState<number | null>(null);
  const [, tick] = useState(0);

  const d = drop.data;
  const s = status.data;
  useEffect(() => { setSelected(null); }, [d?.dayKey, wallet]);

  // UTC rollover: refetch drop and status once resetsAt passes.
  useEffect(() => {
    if (!d?.resetsAt) return;
    const ms = Date.parse(d.resetsAt) - Date.now();
    const minute = setInterval(() => tick((n) => n + 1), 60_000);
    const t = setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: getGetDailyDropQueryKey() });
      void queryClient.invalidateQueries({ queryKey: getGetDailyDropStatusQueryKey() });
    }, Math.max(1000, Math.min(ms + 1500, 2_147_000_000)));
    return () => { clearTimeout(t); clearInterval(minute); };
  }, [d?.resetsAt, queryClient]);

  const items = d?.items ?? [];
  const completed = !!s?.completed && s.dayKey === d?.dayKey;
  const chosen = items.find((i) => i.postId === selected);

  const submit = () => {
    if (!user) { promptLogin?.(); return; }
    if (!d || !chosen || completed || complete.isPending) return;
    complete.mutate({ data: { dayKey: d.dayKey, postId: chosen.postId } }, {
      onSuccess: (next) => {
        queryClient.setQueryData([...getGetDailyDropStatusQueryKey(), wallet], next);
        void queryClient.invalidateQueries({ queryKey: getGetDailyDropStatusQueryKey() });
        toast({ title: "Daily Drop complete", description: next.shieldAvailable ? "Your Streak Shield is ready." : `${next.shieldProgress} of ${SHIELD_EVERY} check in days toward a shield.` });
      },
      onError: (e) => {
        toast({ title: "Could not complete the Daily Drop", description: e instanceof Error ? e.message.split("\n")[0] : "Please try again.", variant: "destructive" });
        void queryClient.invalidateQueries({ queryKey: getGetDailyDropQueryKey() });
        void status.refetch();
      },
    });
  };

  return (
    <section className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-4 sm:p-5 mf-rise" data-testid="section-daily-drop" aria-labelledby="daily-drop-title">
      <div className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-primary/15 blur-2xl" aria-hidden />
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary"><Sparkles className="h-3.5 w-3.5" /> Daily Drop, free</p>
          <h2 id="daily-drop-title" className="mt-1 text-xl font-bold tracking-tight">Discover something new today.</h2>
          <p className="mt-1 max-w-xl text-xs text-muted-foreground">
            Pick a public teaser below and read it. Daily Drops are free and give no points or invites. Actual check in days earn a Streak Shield.
          </p>
        </div>
        {d && <span className="inline-flex items-center gap-1.5 rounded-full bg-background/70 px-3 py-1 font-mono text-xs" data-testid="text-drop-reset"><Clock className="h-3.5 w-3.5" /> New drop in {untilLabel(d.resetsAt)}</span>}
      </div>

      <div className="relative mt-4">
        {drop.isLoading ? (
          <div className="grid gap-2 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
        ) : drop.isError ? (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm" data-testid="status-drop-error">
            <span>Today's drop could not load.</span>
            <Button size="sm" variant="outline" onClick={() => void drop.refetch()} data-testid="button-retry-drop"><RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Retry</Button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-primary/30 bg-background/60 px-4 py-6 text-center text-sm text-muted-foreground" data-testid="text-drop-empty">
            <CalendarCheck className="mx-auto mb-2 h-6 w-6 text-primary/60" />
            No public teasers today yet. Check back after the next UTC reset.
          </div>
        ) : (
          <>
            <p className="mb-2 text-[11px] font-medium text-muted-foreground">
              {d?.featured ? "Today's scheduled teaser" : `Choose one of ${items.length} recent public posts`}. These qualify for the Daily Drop. Exclusive Drops below do not.
            </p>
            <div className={`grid gap-2 ${items.length > 1 ? "sm:grid-cols-3" : ""}`}>
              {items.map((item) => <DropChoice key={item.postId} item={item} selected={selected === item.postId}
                disabled={completed} onSelect={() => setSelected(item.postId)} />)}
            </div>
          </>
        )}
      </div>

      {items.length > 0 && (
        <div className="relative mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 text-xs text-muted-foreground" data-testid="text-drop-state">
            {!user ? "Sign in as a verified member to complete the Daily Drop."
              : completed ? <span className="inline-flex items-center gap-1.5 font-medium text-green-700"><CheckCircle2 className="h-4 w-4" /> Done for today. See you after reset.</span>
              : chosen ? `Selected: ${chosen.creatorName}'s teaser.`
              : "Open a teaser above to unlock the button."}
          </div>
          <Button className="shrink-0" onClick={submit} disabled={!!user && (completed || !chosen || complete.isPending || status.isLoading || status.isError || drop.isError)} data-testid="button-complete-drop">
            {complete.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving</>
              : !user ? "Sign in to complete" : completed ? "Completed" : "I read it, complete"}
          </Button>
        </div>
      )}

      {user && <ShieldPanel status={s} loading={status.isLoading} error={status.isError} retry={() => void status.refetch()} showCheckinLink={showCheckinLink} />}
    </section>
  );
}

function DropChoice({ item, selected, disabled, onSelect }: { item: DailyDropItem; selected: boolean; disabled: boolean; onSelect: () => void }) {
  return (
    <article className={`flex min-w-0 flex-col rounded-xl border bg-background/80 p-3 transition-colors ${selected ? "border-primary ring-2 ring-primary/30" : "border-border"}`} data-testid={`card-drop-${item.postId}`}>
      <div className="flex items-center justify-between gap-2">
        <Link href={`/profile/${item.creatorId}`} className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold hover:text-primary" data-testid={`link-drop-creator-${item.postId}`}>
          <UserRound className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{item.creatorName}</span>
          <span className="truncate font-normal text-muted-foreground">@{item.creatorUsername}</span>
        </Link>
        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">Daily Drop</span>
      </div>
      <p className="mt-2 line-clamp-3 flex-1 text-sm [overflow-wrap:anywhere]">{item.teaser}</p>
      <div className="mt-3 flex gap-2">
        <Link href={`/post/${item.postId}`} onClick={() => { if (!disabled) onSelect(); }}
          className="text-xs font-medium text-primary underline underline-offset-2" data-testid={`link-drop-post-${item.postId}`}>Open post</Link>
        <button type="button" disabled={disabled} onClick={onSelect} aria-pressed={selected}
          className="ml-auto text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50" data-testid={`button-select-drop-${item.postId}`}>
          {selected ? "Selected" : "I read this"}
        </button>
      </div>
    </article>
  );
}

function ShieldPanel({ status, loading, error, retry, showCheckinLink }: {
  status?: { shieldAvailable: boolean; shieldProgress: number; actualDays: number; protectedStreak: number; shieldedDays: string[] };
  loading: boolean; error: boolean; retry: () => void; showCheckinLink: boolean;
}) {
  if (loading) return <Skeleton className="relative mt-4 h-20 rounded-xl" />;
  if (error || !status) return (
    <div role="alert" className="relative mt-4 flex items-center justify-between gap-3 rounded-xl bg-destructive/5 px-4 py-3 text-xs">
      <span>Your shield status could not load.</span>
      <Button size="sm" variant="ghost" onClick={retry} data-testid="button-retry-drop-status">Retry</Button>
    </div>
  );
  const progress = Math.min(SHIELD_EVERY, Math.max(0, status.shieldProgress));
  return (
    <div className="relative mt-4 grid gap-3 rounded-xl border border-border bg-background/70 p-3 sm:grid-cols-[1fr_auto] sm:items-center" data-testid="section-streak-shield">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          {status.shieldAvailable ? <ShieldCheck className="h-4 w-4 text-primary" /> : <Shield className="h-4 w-4 text-muted-foreground" />}
          {status.shieldAvailable ? "Streak Shield ready" : `Streak Shield ${progress} of ${SHIELD_EVERY}`}
        </p>
        <div className="mt-2 flex gap-1" aria-hidden>
          {Array.from({ length: SHIELD_EVERY }).map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${status.shieldAvailable || i < progress ? "bg-primary" : "bg-muted"}`} />)}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Earn one free shield per {SHIELD_EVERY} actual check in days. You can hold only one, so progress pauses while you hold it.
          It covers one missed UTC day. A shielded day gives no points, rewards or mint progress.
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground" data-testid="text-protected-streak">
          Protected streak <span className="font-mono font-semibold text-foreground">{status.protectedStreak}d</span>, actual check in days <span className="font-mono">{status.actualDays}</span>
          {status.shieldedDays.length > 0 && <>, shielded {status.shieldedDays.map(day => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })).join(", ")}</>}. Your onchain streak and rewards stay separate.
        </p>
      </div>
      {showCheckinLink && (
        <div className="sm:text-right">
          <Link href="/daily#daily-checkin" className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/15" data-testid="link-drop-checkin">
            <Flame className="h-3.5 w-3.5" /> Optional check in
          </Link>
          <p className="mt-1 text-[10px] text-muted-foreground">Onchain, needs Monad gas.</p>
        </div>
      )}
    </div>
  );
}
