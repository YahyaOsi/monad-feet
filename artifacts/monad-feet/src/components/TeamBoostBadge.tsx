import { Zap } from "lucide-react";

interface TeamBoostBadgeProps {
  className?: string;
  testId?: string;
}

/**
 * Compact, high-contrast "TEAM BOOST" badge placed in the top-right corner
 * of eligible boosted reward cards and activities for active team members.
 */
export function TeamBoostBadge({ className = "", testId = "badge-team-boost" }: TeamBoostBadgeProps) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-gradient-to-r from-amber-500/15 via-primary/15 to-fuchsia-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 shadow-sm dark:border-amber-400/40 dark:text-amber-300 ${className}`}
    >
      <Zap className="h-3 w-3 fill-amber-500 text-amber-500 dark:fill-amber-300 dark:text-amber-300" aria-hidden />
      TEAM BOOST
    </span>
  );
}
