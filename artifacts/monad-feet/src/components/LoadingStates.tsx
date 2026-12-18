import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** True once `ms` has elapsed while `active` stays true. Resets when inactive. */
export function useSlowFlag(active = true, ms = 8000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!active) return;
    const t = window.setTimeout(() => setSlow(true), ms);
    return () => window.clearTimeout(t);
  }, [active, ms]);
  return slow;
}

/** Shimmer block. Purely decorative; parent region carries the status. */
export function Bone({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("mf-bone block rounded-md", className)} />;
}

/**
 * Accessible status wrapper for layout-matched placeholders. Announces once,
 * fades in after a short delay so fast loads never flash, and after a while
 * explains the wait. Retry only re-runs network reads; never wallet actions.
 */
export function LoadingRegion({
  label, children, className, onRetry, slowAfter = 8000, testId,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  onRetry?: () => void;
  slowAfter?: number;
  testId?: string;
}) {
  const slow = useSlowFlag(true, slowAfter);
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={cn("mf-loading-region", className)} data-testid={testId ?? "status-loading"}>
      <span className="sr-only">{label}</span>
      {slow && <SlowNotice onRetry={onRetry} />}
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function SlowNotice({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  return (
    <div className="mf-rise mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground" data-testid="status-slow-loading">
      <span>{message ?? "This read is taking longer than usual. The network may be busy. You can keep waiting; this screen will not send a transaction."}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-medium text-primary underline-offset-2 hover:underline" data-testid="button-retry-loading">
          Try again
        </button>
      )}
    </div>
  );
}

export function PostCardSkeleton({ withImage = true }: { withImage?: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center gap-3">
        <Bone className="h-10 w-10 rounded-full" />
        <div className="flex-1 space-y-2"><Bone className="h-3.5 w-32" /><Bone className="h-3 w-20" /></div>
      </div>
      <div className="mt-4 space-y-2"><Bone className="h-3.5 w-full" /><Bone className="h-3.5 w-11/12" /><Bone className="h-3.5 w-2/3" /></div>
      {withImage && <Bone className="mt-4 h-52 w-full rounded-lg" />}
      <div className="mt-4 flex gap-4"><Bone className="h-7 w-16" /><Bone className="h-7 w-16" /></div>
    </div>
  );
}

export function FeedSkeleton({ count = 3, onRetry }: { count?: number; onRetry?: () => void }) {
  return (
    <LoadingRegion label="Loading posts" onRetry={onRetry} testId="status-feed-loading">
      <div className="space-y-4">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="mf-stagger" style={{ animationDelay: `${i * 70}ms` }}><PostCardSkeleton withImage={i !== 1} /></div>
        ))}
      </div>
    </LoadingRegion>
  );
}

export function PostDetailSkeleton({ onRetry }: { onRetry?: () => void }) {
  return (
    <LoadingRegion label="Loading post" onRetry={onRetry} testId="status-post-loading">
      <div className="rounded-xl border bg-card p-6">
        <div className="flex items-center gap-3">
          <Bone className="h-12 w-12 rounded-full" />
          <div className="flex-1 space-y-2"><Bone className="h-4 w-40" /><Bone className="h-3 w-24" /></div>
        </div>
        <div className="mt-5 space-y-2.5"><Bone className="h-4 w-full" /><Bone className="h-4 w-full" /><Bone className="h-4 w-3/5" /></div>
        <Bone className="mt-5 h-72 w-full rounded-lg" />
        <div className="mt-5 flex gap-3"><Bone className="h-9 w-20" /><Bone className="h-9 w-24" /></div>
      </div>
      <div className="mt-4 space-y-3 rounded-xl border bg-card p-5">
        <Bone className="h-4 w-28" />
        {[0, 1].map(i => (
          <div key={i} className="flex gap-3"><Bone className="h-8 w-8 rounded-full" /><div className="flex-1 space-y-2"><Bone className="h-3 w-24" /><Bone className="h-3 w-4/5" /></div></div>
        ))}
      </div>
    </LoadingRegion>
  );
}

export function ProfileSkeleton({ onRetry }: { onRetry?: () => void }) {
  return (
    <LoadingRegion label="Loading profile" onRetry={onRetry} testId="status-profile-loading">
      <div className="overflow-hidden rounded-xl border bg-card">
        <Bone className="h-28 w-full rounded-none" />
        <div className="px-6 pb-6">
          <Bone className="-mt-10 h-20 w-20 rounded-full ring-4 ring-card" />
          <div className="mt-3 space-y-2"><Bone className="h-6 w-48" /><Bone className="h-3.5 w-28" /><Bone className="h-3.5 w-3/4" /></div>
          <div className="mt-5 grid grid-cols-3 gap-3">
            {[0, 1, 2].map(i => <div key={i} className="space-y-1.5"><Bone className="h-6 w-12" /><Bone className="h-3 w-16" /></div>)}
          </div>
        </div>
      </div>
      <div className="mt-4 space-y-4"><PostCardSkeleton /><PostCardSkeleton withImage={false} /></div>
    </LoadingRegion>
  );
}

export function ConversationListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <LoadingRegion label="Loading conversations" className="p-2" testId="status-conversations-loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-2 py-3">
          <Bone className="h-10 w-10 rounded-full" />
          <div className="flex-1 space-y-2"><Bone className="h-3.5 w-1/2" /><Bone className="h-3 w-4/5" /></div>
        </div>
      ))}
    </LoadingRegion>
  );
}

export function ThreadSkeleton() {
  const rows = [["w-2/3", false], ["w-1/2", true], ["w-3/5", false], ["w-2/5", true], ["w-1/2", false]] as const;
  return (
    <LoadingRegion label="Loading messages" className="flex-1 space-y-3 p-4" testId="status-thread-loading">
      {rows.map(([w, mine], i) => (
        <div key={i} className={cn("flex", mine && "justify-end")}><Bone className={cn("h-10 rounded-2xl", w)} /></div>
      ))}
    </LoadingRegion>
  );
}

/** Inline value placeholder that holds the exact text box size. */
export function InlineValueSkeleton({ className, label }: { className?: string; label: string }) {
  return (
    <span role="status" className="inline-flex align-middle">
      <span className="sr-only">{label}</span>
      <Bone className={cn("inline-block h-[0.8em] w-[4.5ch]", className)} />
    </span>
  );
}

/** Suspense fallback for lazy route chunks: keeps the content column's footprint. */
export function RouteFallback() {
  return (
    <LoadingRegion label="Opening page" className="mf-route-fallback mx-auto w-full max-w-2xl py-6" testId="status-route-loading">
      <Bone className="mb-5 h-7 w-44" />
      <PostCardSkeleton withImage={false} />
    </LoadingRegion>
  );
}
