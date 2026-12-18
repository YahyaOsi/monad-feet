import { Link } from "wouter";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { PublicShell } from "@/components/public/PublicShell";
import { usePageMetadata } from "@/hooks/usePageMetadata";
import { PUBLIC_SEO } from "@/lib/seo";

export default function ChogAccess() {
  usePageMetadata(PUBLIC_SEO["/chog"].title, PUBLIC_SEO["/chog"].description);
  return <PublicShell>
    <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
      <p className="mfp-mono text-xs uppercase tracking-[.22em] mfp-muted">CHOG Genesis holders</p>
      <h1 className="mfp-display mt-5 max-w-4xl text-[clamp(3rem,8vw,6.5rem)]">Your CHOG NFT. A way into MoFeet.</h1>
      <p className="mfp-muted mt-7 max-w-2xl text-lg leading-relaxed">CHOG Genesis NFT holders can join the MoFeet social and creator community without an invite code after an ownership check and signed registration on Monad Mainnet.</p>
      <Link href="/app" className="mfp-btn mfp-violet mt-8">Connect and check your access <ArrowRight className="h-4 w-4" /></Link>
      <ol className="mt-16 grid gap-5 md:grid-cols-3">{[
        ["01", "Connect your holder wallet", "Use the wallet that currently holds your CHOG Genesis NFT. Sign a message to verify that the wallet is yours. Signing this message costs no gas."],
        ["02", "Verify and register", "The app checks ownership on Monad Mainnet. Complete the signed registration transaction and pay the network gas fee to create your profile."],
        ["03", "Join your creator community", "Explore photo posts, MON creator subscriptions, and daily activities. Current verified holders receive the ChogNFT holder badge."],
      ].map(([n, title, text]) => <li key={n} className="mfp-panel p-7"><span className="mfp-mono text-sm mfp-muted">{n}</span><h2 className="mt-5 text-2xl font-bold">{title}</h2><p className="mfp-muted mt-3 leading-relaxed">{text}</p></li>)}</ol>
      <aside className="mfp-panel mt-10 max-w-3xl p-8"><ShieldCheck className="h-7 w-7" aria-hidden /><h2 className="mt-4 text-2xl font-bold">Clear access rules, no reward promises</h2><p className="mfp-muted mt-3 leading-relaxed">CHOG Genesis and MoFeet NFTs are separate collections. Access through CHOG depends on current ownership. MoFeet NFT minting is not live yet. Holding an NFT or joining the app does not guarantee income, token allocations, or future rewards.</p><p className="mfp-muted mt-4 leading-relaxed">Do not hold a CHOG Genesis NFT? You can register with an unused invite code instead. Read the <Link href="/docs#access" className="underline underline-offset-4">full access guide</Link> before starting.</p></aside>
      <div className="mt-9 flex flex-wrap gap-5 font-semibold"><Link href="/creators" className="underline underline-offset-4">Explore creator subscriptions</Link><Link href="/docs#token" className="underline underline-offset-4">MON payments and future MFEET plans</Link><Link href="/roadmap" className="underline underline-offset-4">Project roadmap</Link></div>
    </section>
  </PublicShell>;
}
