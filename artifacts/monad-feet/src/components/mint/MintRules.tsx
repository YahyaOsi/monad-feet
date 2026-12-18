import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowUpRight, BadgeCheck, Check, Wallet } from "lucide-react";
import type { MintChecklist } from "@workspace/api-client-react";
import "./mint.css";

const ZERO: MintChecklist = {
  verifiedMember: false, checkinDays: 0, publicPosts: 0, subscriberPosts: 0,
  qualifiedReferrals: 0, eligible: false, reviewRequired: true, rulesVersion: "",
};

function tasks(d: MintChecklist) {
  return [
    { id: "verified", title: "App member", detail: "Join MoFeet and verify your wallet.", count: Number(d.verifiedMember), target: 1 },
    { id: "checkins", title: "Check ins", detail: "Check in on two different UTC days.", count: d.checkinDays, target: 2, href: "/daily#daily-checkin", action: "Check in" },
    { id: "public", title: "Public post", detail: "Publish one post everyone can see.", count: d.publicPosts, target: 1, href: "/feed?intent=compose", action: "Write a post" },
    { id: "subscriber", title: "Exclusive post", detail: "Publish one post for subscribers only.", count: d.subscriberPosts, target: 1, href: "/feed?intent=compose&visibility=exclusive", action: "Write an exclusive post" },
    { id: "referral", title: "Invite 1 user", detail: "A friend joins MoFeet using your invite code.", count: d.qualifiedReferrals, target: 1, href: "/daily#invite-codes", action: "Find invite codes" },
  ];
}

export const mintCompletedCount = (data: MintChecklist) => tasks(data).filter(task => task.count >= task.target).length;

export function MintEligibilityBadge() {
  return <span className="inline-flex w-fit items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1.5 text-sm font-semibold text-emerald-800 dark:text-emerald-300" data-testid="status-mint-eligible">
    <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" /> Eligible for the mint
  </span>;
}

export function MintProgress({ data }: { data?: MintChecklist }) {
  const checklist = tasks(data ?? ZERO);
  const completed = checklist.filter(task => task.count >= task.target).length;
  return (
    <section className="mintx-panel" aria-labelledby="mint-tasks-title">
      <div className="mintx-gen-head">
        <div>
          <p className="mintx-kicker">Step 01 / verified tasks</p>
          <h2 id="mint-tasks-title" className="mintx-h2" data-testid="text-mint-status">
            {data?.eligible ? "All five. Locked in." : "Five tasks to GTD."}
          </h2>
        </div>
        <div className="mintx-meter" aria-live="polite">
          <span className="mintx-meter-num" data-testid="text-mint-completed">{completed}<small>/5</small></span>
          <span className="mintx-pips" aria-hidden="true">
            {checklist.map((t, i) => <i key={t.id} className={i < completed ? "on" : ""} />)}
          </span>
        </div>
      </div>
      <progress className="sr-only" max={5} value={completed} aria-label="Tasks complete" />
      <ol className="mintx-tasks">
        {checklist.map(({ id, title, detail, count, target, href, action }, i) => {
          const done = count >= target;
          return <li key={id} className={`mintx-task ${done ? "is-done" : ""}`} style={{ animationDelay: `${i * 60}ms` }} data-testid={`row-mint-${id}`}>
            <span className="mintx-task-no">{done ? <Check aria-hidden="true" /> : String(i + 1).padStart(2, "0")}</span>
            <div className="min-w-0 flex-1">
              <h3 className="mintx-task-title">{title}</h3>
              <p className="mintx-muted text-sm">{detail}</p>
              {data && !done && href && <Link href={href} className="mintx-task-link" data-testid={`link-mint-${id}`}>{action} <ArrowUpRight aria-hidden="true" /></Link>}
            </div>
            <span className="mintx-task-count">{done ? "Done" : `${Math.min(count, target)} / ${target}`}</span>
          </li>;
        })}
      </ol>
      <p className="mintx-fine">Verified activity you already completed counts automatically.</p>
    </section>
  );
}

export function MintLayout({ progress, cta, aside }: { progress: ReactNode; cta?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mintx">
      <header className="mintx-hero">
        <div className="mintx-hero-orbit" aria-hidden="true"><span /><span /><span /></div>
        <p className="mintx-kicker">MoFeet x Monad / NFT mint</p>
        <h1 className="mintx-h1" data-testid="text-mint-title">Earn your <em>GTD</em> spot.</h1>
        <p className="mintx-lede">The MoFeet NFT mint is coming soon. Finish five verified tasks and lock a mint wallet to hold a guaranteed eligibility spot.</p>
        <div className="mintx-chips">
          <span className="mintx-chip is-live"><i /> Mint coming soon</span>
          <span className="mintx-chip">Members only</span>
          <span className="mintx-chip">No NFT minted yet</span>
        </div>
        {cta && <div className="mt-5">{cta}</div>}
      </header>
      {progress}
      {aside}
      <p className="mintx-fine mintx-legal">A GTD spot is eligibility for the upcoming mint. It is not a minted, owned or transferable NFT.</p>
    </div>
  );
}

export function ConnectCta() {
  return <Link href="/app?returnTo=%2Fmint" className="mintx-btn mintx-btn-amber" data-testid="link-mint-connect">
    <Wallet aria-hidden="true" /> Connect Wallet
  </Link>;
}

export function MintGuestPage() {
  return <MintLayout cta={<ConnectCta />} progress={<MintProgress />} />;
}
