import { Link } from "wouter";
import { ArrowRight, Camera, Coins, LockKeyhole } from "lucide-react";
import { PublicShell } from "@/components/public/PublicShell";
import { usePageMetadata } from "@/hooks/usePageMetadata";
import { PUBLIC_SEO } from "@/lib/seo";

const QUESTIONS = [
  ["Can I earn from exclusive content?", "Creators can receive MON through paid subscriptions. Build an audience with public posts, then publish photos and captions for subscribers. Your earnings depend on people choosing to subscribe; there is no guaranteed income."],
  ["Can I sell images individually?", "MoFeet currently offers monthly creator subscriptions, not individual photo sales. Subscribers support a creator and receive access to that creator's exclusive posts during their active subscription."],
  ["How do MON subscriptions work?", "A creator sets a monthly subscription price in MON, Monad's native currency. Each subscription lasts 30 days. A successful wallet transaction and receipt verification are required before subscriber access is granted."],
  ["Are my posts stored entirely on Monad?", "Publication proofs and confirmed likes are recorded on Monad. Photos, captions, and everyday app data use the platform's services. Publishing requires a successful matching transaction, and published posts cannot be deleted through the app."],
];

export default function Creators() {
  usePageMetadata(PUBLIC_SEO["/creators"].title, PUBLIC_SEO["/creators"].description);
  return <PublicShell>
    <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
      <p className="mfp-mono text-xs uppercase tracking-[.22em] mfp-muted">For photo creators on Monad</p>
      <h1 className="mfp-display mt-5 max-w-4xl text-[clamp(3rem,8vw,6.5rem)]">Your photos. Your community. Exclusive content in MON.</h1>
      <p className="mfp-muted mt-7 max-w-2xl text-lg leading-relaxed">MoFeet is live on Monad Mainnet. Every member can become a creator from day one after registration, with no follower count milestone. Post public photos, set a monthly price, share exclusive content with subscribers and receive MON from your audience.</p>
      <div className="mt-8 flex flex-wrap gap-3"><Link href="/app" className="mfp-btn mfp-violet">Start your creator profile <ArrowRight className="h-4 w-4" /></Link><Link href="/docs#subscriptions" className="mfp-btn">Read about subscriptions</Link></div>
      <div className="mt-16 grid gap-5 md:grid-cols-3">
        {[{ Icon: Camera, title: "Share what makes you different", text: "Give people a reason to follow with public photo posts, captions, replies, and a profile they can share." }, { Icon: LockKeyhole, title: "Make room for your subscribers", text: "Publish exclusive photos for active subscribers. Public share links never unlock paid posts." }, { Icon: Coins, title: "Set your monthly MON price", text: "Offer 30 days of subscriber access at your listed price. Payments use MON on Monad Mainnet." }].map(({ Icon, title, text }) => <article key={title} className="mfp-panel p-7"><Icon className="h-6 w-6" aria-hidden /><h2 className="mt-5 text-2xl font-bold">{title}</h2><p className="mfp-muted mt-3 leading-relaxed">{text}</p></article>)}
      </div>
    </section>
    <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-8">
      <h2 className="mfp-display text-4xl sm:text-5xl">Before you get started</h2>
      <p className="mfp-muted mt-5 max-w-2xl text-lg">Connect a compatible crypto wallet, sign a message, and register with an unused invite or verified <Link href="/chog" className="underline underline-offset-4">CHOG Genesis NFT access</Link>. Connecting and signing in cost no gas. Registration and publishing on Monad require MON for gas.</p>
      <div className="mt-9 grid gap-4 md:grid-cols-2">{QUESTIONS.map(([q, a]) => <article key={q} className="mfp-panel p-7"><h3 className="text-xl font-bold">{q}</h3><p className="mfp-muted mt-3 leading-relaxed">{a}</p></article>)}</div>
      <p className="mfp-muted mt-8 text-sm">MoFeet is an exclusive content app, not an investment product. Daily activity points have no fixed cash value. Read the <Link href="/docs#token" className="underline underline-offset-4">planned MFEET ecosystem details</Link> separately from today's MON payments.</p>
    </section>
  </PublicShell>;
}
