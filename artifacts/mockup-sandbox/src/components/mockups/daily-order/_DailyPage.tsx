import "./_group.css";
import { ArrowUpRight, CalendarDays, Check, Clock3, Flame, Gift, Hand, History, Shield, Sparkles, Users, Wallet } from "lucide-react";

type SectionKey = "drop" | "streak" | "spa" | "bonus" | "milestones" | "x" | "invites" | "recovery" | "history";

const currentOrder: SectionKey[] = ["drop", "streak", "spa", "recovery", "history", "bonus", "milestones", "x", "invites"];
const requestedOrder: SectionKey[] = ["streak", "drop", "spa", "bonus", "milestones", "x", "invites", "recovery", "history"];
const card = "rounded-2xl border border-border bg-card p-5";
const title = "text-lg font-semibold tracking-tight";
const description = "mt-1 text-sm text-muted-foreground";
const button = "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground";

export function DailyPagePreview({ order }: { order: "current" | "requested" }) {
  const sections = order === "current" ? currentOrder : requestedOrder;
  return <main className="dark min-h-screen bg-background px-4 py-5 text-foreground sm:px-6 sm:py-8">
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-primary/10 via-card to-card p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Your daily rewards</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Check in. Earn points. Grow together.</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">A little activity goes a long way. Check in, join us on X, and collect points and invite codes to bring your friends along. Enjoy free community rewards, or choose a spa treatment for an extra points boost.</p>
        <p className="mt-2 text-xs text-muted-foreground">Your points are intended for future $MFEET conversion. Timing and rates are not set. Onchain check ins need network gas; optional treatments show their MON price before you pay.</p>
      </header>
      <div className="space-y-5">
        {sections.map((section) => <section key={section} data-section-key={section} data-testid={`preview-section-${section}`}>
          {section === "drop" && <DailyDrop />}
          {section === "streak" && <DailyStreak />}
          {section === "spa" && <FootSpa />}
          {section === "bonus" && <DailyBonus />}
          {section === "milestones" && <Milestones />}
          {section === "x" && <Community />}
          {section === "invites" && <InviteCodes />}
          {section === "recovery" && <Recovery />}
          {section === "history" && <HistorySection />}
        </section>)}
      </div>
    </div>
  </main>;
}

function DailyStreak() {
  return <article id="daily-checkin" className={`${card} scroll-mt-20`}>
    <h2 className={`${title} flex items-center gap-2`}><Flame className="h-5 w-5 text-orange-500" /> Daily Streak</h2>
    <p className={description}>Start with 10 points at registration. Check in for +10 points once per UTC day (resets at 00:00 UTC). One time milestones add extra rewards. Buying a spa treatment does not check you in.</p>
    <div className="mt-4 grid grid-cols-3 gap-3">
      { [["Current", "4", "days"], ["Best", "8", "days"], ["Points", "125", "total"]].map(([label, value, unit]) =>
        <div key={label} className="rounded-xl bg-muted p-3 text-center"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-bold text-primary">{value}</p><p className="text-xs text-muted-foreground">{unit}</p></div>)}
    </div>
    <button className={`${button} mt-4 h-12 w-full`}><Flame className="h-4 w-4" /> Sign and check in on Monad</button>
  </article>;
}

function DailyDrop() {
  return <article className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-4 sm:p-5">
    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary"><Sparkles className="h-3.5 w-3.5" /> Daily Drop, free</p>
    <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-bold tracking-tight">Discover something new today.</h2><p className="mt-1 max-w-xl text-xs text-muted-foreground">Pick a public teaser below and read it. Daily Drops are free and give no points or invites. Actual check in days earn a Streak Shield.</p></div>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-background/70 px-3 py-1 font-mono text-xs"><Clock3 className="h-3.5 w-3.5" /> New drop in 08:42</span>
    </div>
    <p className="mb-2 mt-4 text-[11px] font-medium text-muted-foreground">Choose one of 3 recent public posts. These qualify for the Daily Drop. Exclusive Drops below do not.</p>
    <div className="grid gap-2 sm:grid-cols-3">
      {["A quiet morning ritual", "Small wins that add up", "A favorite from this week"].map((teaser, index) => <div key={teaser} className="flex min-w-0 flex-col rounded-xl border border-border bg-background/80 p-3">
        <span className="text-xs font-semibold">Creator {index + 1}</span><p className="mt-2 line-clamp-2 flex-1 text-sm">{teaser}</p>
        <div className="mt-3 flex gap-2 text-xs"><span className="text-primary underline">Open post</span><span className="ml-auto text-muted-foreground">I read this</span></div>
      </div>)}
    </div>
    <div className="mt-4 flex flex-col gap-3 rounded-xl border border-border bg-background/70 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0"><p className="flex items-center gap-1.5 text-sm font-semibold"><Shield className="h-4 w-4" /> Streak Shield 4 of 7</p><div className="mt-2 flex gap-1">{Array.from({length:7},(_,i)=><span key={i} className={`h-1.5 flex-1 rounded-full ${i<4?"bg-primary":"bg-muted"}`} />)}</div><p className="mt-2 text-[11px] text-muted-foreground">Earn one free shield per 7 actual check in days. It covers one missed UTC day and gives no points, rewards or mint progress.</p></div>
      <span className="text-xs text-primary">Optional check in</span>
    </div>
  </article>;
}

function FootSpa() {
  return <article id="daily-spa" className={card}>
    <div><h2 className={title}>Your daily foot spa</h2><p className={description}>Optional treatments earn points, and massages and pedicures also earn invite codes. Limits reset at 00:00 UTC.</p></div>
    <p className="mt-4 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">Each treatment has the listed MON price plus network gas. Review the amount in the confirmation before opening your wallet.</p>
    <div className="mt-4 grid gap-3 md:grid-cols-3">
      {["Daily wash", "Massage", "Pedicure"].map((name, i) => <div key={name} className="flex flex-col rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">{i===0?<Sparkles className="h-5 w-5"/>:i===1?<Hand className="h-5 w-5"/>:<CalendarDays className="h-5 w-5"/>}</div>
        <h3 className="text-base font-semibold">{name}</h3><p className="mt-1 text-xs text-muted-foreground">Points and daily limit shown from your live account.</p>
        <dl className="mt-3 space-y-1 text-sm"><Row label="Next reward" value="Points vary" /><Row label="Today" value="1 of 10" /><Row label="Invite code" value={i===0?"Not included":"Progress shown"} /></dl>
        <button className={`${button} mt-4 w-full`}><Wallet className="h-4 w-4"/> See price and confirm</button>
      </div>)}
    </div>
    <p className="mt-4 text-sm text-muted-foreground">Invite codes come from lifetime counts per treatment: wash never gives one, massage gives one every 7, pedicure every 3. Earned codes appear in Invite Codes below.</p>
  </article>;
}

function DailyBonus() {
  return <article className={`${card} border-primary/25`}>
    <div className="flex items-start justify-between gap-3"><div><h2 className={`${title} flex items-center gap-2`}><Gift className="h-5 w-5 text-primary" /> Daily bonus</h2><p className={description}>A new task every UTC day. Finish it, then claim your points.</p></div><span className="rounded-full bg-muted px-2.5 py-1 font-mono text-[11px] text-muted-foreground">14:27:08</span></div>
    <div className="mt-4 flex items-baseline justify-between gap-3"><p className="text-lg font-semibold">Your daily task</p><span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-sm font-bold text-primary">+10</span></div>
    <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full w-2/3 rounded-full bg-primary"/></div>
    <div className="mt-1.5 flex justify-between text-xs text-muted-foreground"><span>2 of 3</span><span>1 to go</span></div>
    <button className={`${button} mt-4 w-full`}>Go do it</button>
  </article>;
}

function Milestones() {
  const items = [["Day 2 streak", 4, 2, "1 invite + 10 points"], ["Day 5 streak", 4, 5, "1 invite + 50 points"], ["Day 7 streak", 4, 7, "2 invites + 100 points"], ["5 posts", 4, 5, "1 invite + 10 points"], ["10 posts", 4, 10, "1 invite + 10 points"]];
  return <article className={card}><h2 className={title}>One time milestone progress</h2><p className={description}>These bonuses are in addition to the daily +10 baseline. Codes and points are awarded once per account.</p>
    <div className="mt-4 space-y-4">{items.map(([label,current,target,reward])=><div key={String(label)} className="space-y-1.5"><div className="flex items-center justify-between gap-2 text-sm"><span className="flex items-center gap-2 font-medium"><Check className="h-4 w-4 text-green-600"/>{label}</span><span className="text-xs text-muted-foreground">+{reward}</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:`${Math.min(100,Number(current)/Number(target)*100)}%`}}/></div><div className="flex justify-between text-xs text-muted-foreground"><span>{current} / {target}</span><span>{Number(current)>=Number(target)?"Earned":`${Number(target)-Number(current)} more to go`}</span></div></div>)}</div>
    <p className="mt-4 text-xs text-muted-foreground">Codes appear automatically in the Invite Codes section below once earned.</p>
  </article>;
}

function Community() {
  const tasks = [["Follow @mofeetapp", "5"], ["Like a @mofeetapp post", "5"], ["Comment on a @mofeetapp post", "5"], ["Turn on notifications", "5"], ["Write a post about @mofeetapp", "10"]];
  return <article className={card}><h2 className={`${title} flex items-center gap-2`}><span className="font-bold">𝕏</span> Community on X</h2><p className={description}>Self report completed actions to earn points. X activity is not verified.</p><p className="mt-3 text-xs text-muted-foreground">Follow, like, comment and notifications: 5 points each, once per account. Write a post: 10 points once per UTC day. X tasks give points only, not invite codes.</p>
    <ul className="mt-4 space-y-2">{tasks.map(([task,points])=><li key={task} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"><span className="text-sm font-medium">{task} <span className="text-muted-foreground">+{points} points</span></span><span className="inline-flex items-center gap-3 text-xs underline">Open X <span className="rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground no-underline">Claim the points</span></span></li>)}</ul>
    <p className="mt-3 text-xs text-muted-foreground">Clicking Open X does not claim a reward. Only confirm after doing the action. Rewards are stored on your account.</p>
  </article>;
}

function InviteCodes() {
  return <article id="invite-codes" className={`${card} scroll-mt-20`}><h2 className={title}>Invite Codes</h2><p className={description}>Each code lets one friend join. It is marked Used when they finish signing up and cannot be used again. Referrals earn 10, 20, 30, 40 then 50 points per friend (capped at 50 each).</p>
    <div className="mt-4 rounded-xl bg-muted/40 px-4 py-6 text-center text-muted-foreground"><Users className="mx-auto mb-2 h-8 w-8 opacity-40"/><p className="text-sm">No invite codes yet.</p><p className="mt-1 text-xs">Reach day 2 of your streak or publish 5 posts to earn one.</p></div>
  </article>;
}

function Recovery() {
  return <article className={card}><h2 className={`${title} flex items-center gap-2`}><Shield className="h-4 w-4"/> Unsynced spa payments</h2><p className={description}>Transactions saved in this browser for this wallet and contract. Sync credits them without paying again. The server verifies each receipt on chain before awarding anything.</p><p className="mt-4 rounded-lg bg-muted/40 px-3 py-3 text-sm text-muted-foreground">Nothing waiting. Every saved payment has been credited.</p><div className="mt-4 flex flex-col gap-2 sm:flex-row"><input aria-label="Lost browser data? Paste a transaction hash" placeholder="Lost browser data? Paste a 0x transaction hash" className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 font-mono text-xs"/><button className="h-10 rounded-md border border-input px-4 text-sm font-medium">Recover</button></div></article>;
}

function HistorySection() {
  return <article className={card}><h2 className={`${title} flex items-center gap-2`}><History className="h-4 w-4"/> Credited treatments</h2><p className="mt-4 text-sm text-muted-foreground">No credited treatments yet. Your first wash is 5 points.</p><span className="sr-only"><ArrowUpRight/></span></article>;
}

function Row({label,value}:{label:string;value:string}) {
  return <div className="flex justify-between gap-3 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>;
}
