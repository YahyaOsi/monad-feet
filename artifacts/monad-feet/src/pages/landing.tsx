import { Link } from "wouter";
import { ArrowRight, Lock, Camera, Coins, Flame, Users, KeyRound, CalendarClock, Image, Trophy, WalletCards, ChartNoAxesCombined, type LucideIcon } from "lucide-react";
import { SiTelegram, SiX } from "react-icons/si";
import { FootMark, PublicShell, Reveal, ExternalLink } from "@/components/public/PublicShell";
import { TREATMENTS } from "@/content/publicContent";
import { HOMEPAGE_CONTENT } from "@/content/homepageContent";
import { usePageMetadata } from "@/hooks/usePageMetadata";
import { PUBLIC_SEO } from "@/lib/seo";
import { PROJECT_SOCIALS } from "@/lib/publicSite";

const TICKER: { icon: LucideIcon; label: string }[] = [
  { icon: Lock, label: "Exclusive posts" },
  { icon: Image, label: "Public photos" },
  { icon: Coins, label: "Monthly MON subscriptions" },
  { icon: Lock, label: "Private feed" },
  { icon: Flame, label: "Daily streaks" },
  { icon: Camera, label: "Foot spa rewards" },
  { icon: ChartNoAxesCombined, label: "Weekly stats" },
  { icon: Trophy, label: "Leaderboards" },
  { icon: WalletCards, label: "Wallet identity" },
];

const FEATURES = HOMEPAGE_CONTENT.features.map((feature, index) => ({
  ...feature, icon: [Camera, Coins, Flame, Users][index],
}));

export default function Landing() {
  usePageMetadata(
    PUBLIC_SEO["/"].title,
    PUBLIC_SEO["/"].description,
  );

  const connect = (testId: string, label = "Open app") => (
    <Link href="/app" className="mfp-btn mfp-violet" data-testid={testId}>
      {label} <ArrowRight className="h-4 w-4" />
    </Link>
  );

  return (
    <PublicShell>
      <section className="relative isolate overflow-hidden" aria-labelledby="hero-heading">
        <div className="pointer-events-none absolute inset-0 -z-10" style={{ background: "radial-gradient(ellipse at 13% 18%, hsl(var(--mfp-violet) / .12), transparent 52%), radial-gradient(ellipse at 85% 80%, hsl(var(--mfp-sun) / .1), transparent 47%)" }} aria-hidden />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-5 pb-14 pt-11 sm:px-8 sm:py-16 lg:grid-cols-[1.15fr_1fr] lg:items-center lg:gap-16 lg:py-20">
          <div className="min-w-0">
            <p className="mfp-mono text-xs font-semibold uppercase tracking-[0.18em]" style={{ color: "hsl(var(--mfp-violet))" }}>
              Exclusive content for crypto creators
            </p>
            <h1 id="hero-heading" className="mfp-display mt-5 text-[clamp(3.75rem,11vw,7.75rem)] sm:mt-6" data-testid="text-hero-title">
              Mo<span style={{ color: "hsl(var(--mfp-violet))" }}>Feet</span>
            </h1>
            <p className="mt-5 max-w-xl text-pretty text-[clamp(1.35rem,3.1vw,1.9rem)] font-semibold leading-tight tracking-tight sm:mt-6" data-testid="text-hero-tagline">
              {HOMEPAGE_CONTENT.tagline}
            </p>
            <p className="mt-4 max-w-[42ch] text-pretty text-base leading-relaxed mfp-muted sm:text-lg" data-testid="text-welcome">
              {HOMEPAGE_CONTENT.welcome}
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link href="/creators" className="mfp-btn mfp-violet justify-center" data-testid="button-monetize-alpha">
                Monetize Your Alpha <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/app" className="mfp-btn justify-center" data-testid="button-unlock-exclusive">
                Unlock Exclusive Content <Lock className="h-4 w-4" />
              </Link>
            </div>
            <Link href="/feed" className="mt-4 inline-block text-sm font-semibold underline underline-offset-4">
              {HOMEPAGE_CONTENT.browse}
            </Link>
            <p className="mt-5 max-w-[48ch] text-pretty text-sm leading-relaxed mfp-muted">{HOMEPAGE_CONTENT.network} <Link href="/docs#faq" className="font-semibold underline underline-offset-4" data-testid="link-hero-facts">Read the project facts</Link>.</p>
          </div>

          <figure className="mfp-panel relative mx-auto w-full min-w-0 max-w-[25rem] overflow-hidden shadow-[0_24px_70px_-35px_hsl(var(--mfp-violet)/.6)] lg:mr-0" data-testid="preview-locked-post">
              <div className="flex items-center gap-3 border-b mfp-line px-5 py-4">
                <span className="mfp-violet inline-flex h-10 w-10 items-center justify-center rounded-full" aria-hidden>
                  <FootMark className="h-5 w-3" rotate={-12} />
                </span>
                <div className="min-w-0">
                  <p className="font-bold leading-tight">Example creator</p>
                  <p className="mfp-mono text-[11px] mfp-muted">Sample post</p>
                </div>
                <span className="mfp-mono ml-auto rounded-full border mfp-line px-2.5 py-1 text-[10px] uppercase tracking-widest">Exclusive</span>
              </div>
              <div className="relative isolate aspect-[5/4] overflow-hidden lg:aspect-square">
                <div className="absolute inset-0 -z-10" style={{ background: "radial-gradient(ellipse at 24% 15%, hsl(var(--mfp-violet) / .55), transparent 68%), radial-gradient(ellipse at 90% 95%, hsl(var(--mfp-sun) / .34), transparent 62%), hsl(var(--mfp-paper))" }} aria-hidden />
                <div className="pointer-events-none absolute inset-3 rounded-2xl border opacity-50 mfp-line" aria-hidden />
                <FootMark className="pointer-events-none absolute -right-7 bottom-1 h-52 w-36 opacity-[.12] sm:h-64 sm:w-44" rotate={22} />
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center">
                  <span className="mfp-violet inline-flex h-14 w-14 items-center justify-center rounded-2xl"><Lock className="h-6 w-6" aria-hidden /></span>
                  <p className="px-6 font-bold">Photo for subscribers</p>
                </div>
              </div>
              <figcaption className="border-t mfp-line px-5 py-4 text-sm mfp-muted" data-testid="text-preview-label">
                Example only. Not a real creator or post.
              </figcaption>
          </figure>
        </div>
      </section>

      <div className="overflow-hidden border-y mfp-line py-3" style={{ background: "hsl(var(--mfp-violet) / .08)" }} aria-hidden>
        <div className="mfp-marquee">
          {[...TICKER, ...TICKER].map(({ icon: Icon, label }, i) => (
            <span key={i} className="mx-5 whitespace-nowrap text-sm font-semibold mfp-muted">
              <Icon className="mr-2 inline-block h-4 w-4 align-middle" aria-hidden />
              {label}
              <span className="ml-5 text-xs" style={{ color: "hsl(var(--mfp-violet))" }} aria-hidden>◆</span>
            </span>
          ))}
        </div>
      </div>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24" aria-labelledby="features-heading">
        <Reveal>
          <h2 id="features-heading" className="mfp-display max-w-3xl text-[clamp(2.4rem,6vw,4.5rem)]">
            Where creators and community connect.
          </h2>
        </Reveal>
        <div className="mt-8 grid gap-4 sm:mt-12 sm:grid-cols-2">
          {FEATURES.map((f, i) => (
            <Reveal key={f.title} delay={i * 90}>
              <div className="mfp-panel h-full p-7" data-testid={`card-feature-${i}`}>
                <f.icon className="h-6 w-6" style={{ color: "hsl(var(--mfp-violet))" }} aria-hidden />
                <h3 className="mt-6 text-2xl font-bold tracking-tight">{f.title}</h3>
                <p className="mfp-muted mt-2 max-w-md">{f.desc}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="border-y mfp-line" style={{ background: "hsl(var(--mfp-paper2))" }} aria-labelledby="spa-heading">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
          <Reveal>
            <p className="mfp-mono text-xs uppercase tracking-[0.25em] mfp-muted">The foot spa</p>
            <h2 id="spa-heading" className="mfp-display mt-4 max-w-3xl text-[clamp(2.4rem,6vw,4.5rem)]">
              Three treatments. One daily ritual.
            </h2>
            <p className="mfp-muted mt-5 max-w-xl">
              {HOMEPAGE_CONTENT.spa}
            </p>
          </Reveal>
          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {TREATMENTS.map((t, i) => (
              <Reveal key={t.name} delay={i * 100}>
                <article className="mfp-panel flex h-full flex-col p-7" data-testid={`card-treatment-${t.name.toLowerCase()}`}>
                  <p className="mfp-mono text-sm mfp-muted">{t.price}</p>
                  <h3 className="mfp-display mt-3 text-5xl">{t.name}</h3>
                  <p className="mt-6 text-sm mfp-muted">Rewarded purchases</p>
                  <p className="mfp-mono text-sm">{t.doubles}</p>
                  <p className="mt-6 text-sm mfp-muted">Total points per day</p>
                  <p className="mfp-display text-5xl" style={{ color: "hsl(var(--mfp-violet))" }}>{t.total}</p>
                  <p className="mt-auto pt-6 text-sm mfp-muted">{t.invite}</p>
                </article>
              </Reveal>
            ))}
          </div>
          <Link href="/docs#foot-spa" className="mt-8 inline-flex items-center gap-2 font-semibold underline underline-offset-4" data-testid="link-spa-docs">
            Full reward details <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24" aria-labelledby="access-heading">
        <Reveal>
          <h2 id="access-heading" className="mfp-display text-[clamp(2.4rem,6vw,4.5rem)]">How to get in</h2>
        </Reveal>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <Reveal>
            <div className="mfp-panel h-full p-7" data-testid="card-access-invite">
              <KeyRound className="h-6 w-6" style={{ color: "hsl(var(--mfp-violet))" }} aria-hidden />
              <h3 className="mt-5 text-2xl font-bold">Invite code <span className="mfp-sun mfp-mono ml-2 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-widest">Open now</span></h3>
              <p className="mfp-muted mt-2">If you do not hold a CHOG Genesis NFT, join with an unused invite code. Request one from <a href={PROJECT_SOCIALS.x} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold underline underline-offset-4"><SiX aria-hidden />{PROJECT_SOCIALS.xHandle} on X</a>, or ask an existing member. Then connect your wallet and complete registration.</p>
              <div className="mt-6">{connect("button-connect-access-wallet")}</div>
            </div>
          </Reveal>
          <Reveal delay={100}>
            <div className="mfp-panel h-full p-7" data-testid="card-access-nft">
              <CalendarClock className="h-6 w-6" style={{ color: "hsl(var(--mfp-violet))" }} aria-hidden />
              <h3 className="mt-5 text-2xl font-bold">CHOG NFT access <span className="mfp-mono mfp-muted ml-2 text-[10px] uppercase tracking-widest">Open now</span></h3>
              <p className="mfp-muted mt-2">
                Hold a CHOG Genesis NFT in your wallet to join without an invite after an ownership check and signed registration. Current holders receive the ChogNFT holder badge. MoFeet NFT access is not available yet; its mint is coming soon.
              </p>
              <Link href="/roadmap" className="mt-6 inline-flex items-center gap-2 font-semibold underline underline-offset-4" data-testid="link-access-roadmap">
                See the roadmap <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-8 sm:pb-24">
        <Reveal>
          <div className="mfp-violet rounded-[2rem] p-8 sm:p-14">
            <h2 className="mfp-display text-[clamp(2.4rem,6vw,4.5rem)]">Follow along.</h2>
            <p className="mt-4 max-w-md opacity-90">Updates and community conversation happen on X and Telegram.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ExternalLink href={PROJECT_SOCIALS.x} testId="link-cta-x" className="mfp-btn mfp-sun"><SiX aria-hidden />{PROJECT_SOCIALS.xHandle} on X<ArrowRight className="h-4 w-4" /></ExternalLink>
              <ExternalLink href={PROJECT_SOCIALS.telegram} testId="link-cta-telegram" className="mfp-btn"><SiTelegram aria-hidden />Telegram<ArrowRight className="h-4 w-4" /></ExternalLink>
            </div>
          </div>
        </Reveal>
      </section>
    </PublicShell>
  );
}
