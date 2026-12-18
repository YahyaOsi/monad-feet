import { Link } from "wouter";
import { CircleDashed, RefreshCw, ListChecks } from "lucide-react";
import { useMintChecklist } from "@/hooks/useMintChecklist";
import { Button } from "@/components/ui/button";

import { MintEligibilityBadge, mintCompletedCount } from "./MintRules";

/** Compact status for feed and wallet. Never shows a cached badge when the API errors. */
export function MintStatusCard() {
  const state = useMintChecklist();
  if (state.kind === "guest") return null;
  return (
    <section data-testid="card-mint-status" aria-live="polite"
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/10 via-card to-accent/30 px-4 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
        <ListChecks className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Mint checklist</p>
        {state.kind === "loading" && <div className="mt-1 h-4 w-40 animate-pulse rounded bg-muted" data-testid="status-mint-loading" />}
        {state.kind === "error" && <p className="text-sm" role="alert" data-testid="status-mint-error">Status unavailable right now.</p>}
        {state.kind === "ready" && (state.data.eligible
          ? <MintEligibilityBadge />
          : <p className="flex items-center gap-1.5 text-sm" data-testid="status-mint-progress"><CircleDashed className="h-4 w-4 text-muted-foreground" />{mintCompletedCount(state.data)} of 5 tasks complete</p>)}
      </div>
      {state.kind === "error"
        ? <Button size="sm" variant="outline" onClick={state.retry} disabled={state.retrying} data-testid="button-mint-retry"><RefreshCw className={`mr-1 h-3.5 w-3.5 ${state.retrying ? "animate-spin" : ""}`} />Retry</Button>
        : <Button size="sm" variant="ghost" asChild><Link href="/mint" data-testid="link-mint-checklist">View checklist</Link></Button>}
    </section>
  );
}
