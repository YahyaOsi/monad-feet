# Threat Model

## Project Overview

MoFeet (formerly Monad Feet) is a membership-gated Web3 creator platform. Creators publish public and
subscriber-only ("exclusive"/paid) image posts; members subscribe in MON on Monad Mainnet (chain ID 143),
earn activity points/streaks, and join via invite code or verified CHOG Genesis NFT ownership.

Tech stack:
- **Monorepo:** pnpm workspaces, Node 24, TypeScript 5.9
- **API:** Express 5 (`artifacts/api-server`), PostgreSQL + Drizzle ORM, Zod validation
- **Web:** React + Vite + Tailwind (`artifacts/monad-feet`), wouter routing; a small SSR layer
  (`src/lib/share*.ts`, `scripts/serve.mjs`) renders anonymous share pages/cards for crawlers and guests
- **Auth:** Wallet signatures (RainbowKit/Wagmi/viem) → server-issued HttpOnly session cookie; no email/social login
- **Storage:** Google Cloud Storage via Replit Object Storage (presigned uploads, server-mediated downloads)
- **Deployment:** Autoscale, public visibility, primary `https://monadfeet.social`

## Assets

- **Wallet sessions** — HttpOnly cookie tokens (`walletAuth.ts`). Compromise = account impersonation.
- **Subscriber-only ("exclusive"/paid) post content and images** — must only reach the author or a
  verified, actively-paying subscriber.
- **User PII** — email, wallet address, registration tx hash, streak data — owner-only on profile reads.
- **Media objects** — GCS objects with a `visibility` binding (`unbound` | `public` | `private` | `teaser`).
- **On-chain evidence** — registration/subscription/post/like receipts verified server-side; client-supplied
  tx hashes alone must never grant access.
- **Application secrets** — DB connection string, platform/treasury keys, `DELTAV_API_KEY` — server-only.

## Trust Boundaries

- **Guest / Authenticated** — Guest (anonymous) discovery is intentionally open for a projected subset:
  `GET /posts` (confirmed posts only, paid ones locked), `GET /posts/:id`, `/posts/:id/comments`,
  `/public/profiles/:slug`, `/users/:id`, `/public/featured-creators`, `/leaderboard`. Everything else
  requires a verified wallet session. Enforced in `walletAuth.ts` `isPublicShareRead` + `protectApi`.
- **Authenticated / Verified-member** — A session alone is insufficient for member features: the wallet must
  have verified on-chain registration (and live CHOG ownership when `admissionMethod === "chog"`). An
  unverified session is downgraded to anonymous for public reads (no `x-wallet-address` set).
- **Non-subscriber / Subscriber** — Paid content gating is enforced per-request via
  `contentPrivacy.ts` (`verifiedCreatorIds`/`canReadCreator` with payment-receipt join) at both the route
  projection layer and the `privateResponses` response filter.
- **Browser / API** — Client is untrusted; writes require same-origin and session cookie; `walletAddress`
  fields in bodies must match the session.
- **Server / Object storage** — Downloads go through `/storage/objects/*` and `/storage/public-objects/*`
  which run `mayReadMedia` authorization before streaming; teaser objects are anonymously readable by design,
  private objects require a paying subscriber.
- **SSR share layer / API** — The web server fetches the API over loopback (`127.0.0.1:8080`) with
  `credentials: omit`, so share pages/cards only ever render the anonymous projection.

## Scan Anchors

- **Production entry points:** `artifacts/api-server/src/routes/*` (mounted in `routes/index.ts`), gated by
  `artifacts/api-server/src/lib/walletAuth.ts` (`protectApi`).
- **Highest-risk logic:**
  - `artifacts/api-server/src/lib/contentPrivacy.ts` — media visibility bindings, `mayReadMedia`,
    subscription verification, `privateResponses` output filtering. Central to paid-content isolation.
  - `artifacts/api-server/src/routes/posts.ts` — post list/detail projection, teaser handling, image binding.
  - `artifacts/api-server/src/routes/users.ts` — public profile projection, owner-only field gating.
  - `artifacts/api-server/src/routes/storage.ts` — object download authorization.
  - `artifacts/monad-feet/src/lib/sharePages.ts`, `shareCard.ts`, `shareHttp.ts`, `seoHtml.ts`,
    `shareNavigation.ts` — SSR for guests: XSS escaping, SSRF surface, open-redirect handling.
- **Public vs authenticated vs admin:** No admin role; privilege tiers are guest → authenticated →
  verified-member → creator(owner)/subscriber. Authorization is subject/object/action/scope based around
  `authorId`/`creatorId`/`ownerId` with session-derived actor.
- **Dev-only / ignore unless proven reachable:** `artifacts/mockup-sandbox` (design canvas, `/__mockup`).

## Threat Categories

### Spoofing
Authentication is wallet-signature based with a server-verified challenge (`verifyChallenge`) and an HttpOnly,
SameSite=Lax, `Secure` (in production) cookie. Member access additionally requires server-stored, receipt-verified
registration evidence (`verifiedRegistrations`) and live CHOG ownership for CHOG admissions. Guarantee:
client-supplied `x-wallet-address` headers and tx hashes must never establish identity or grant access on their own.

### Tampering
Post publication, likes, subscriptions, and registration require server-side on-chain receipt verification.
Media visibility is bound by a single conditional UPDATE keyed on trusted owner/path, so provenance cannot be
claimed from user metadata or a legacy URL. Teaser text/image must differ from the full post and may not
contain links. Guarantee: all privileged state changes must verify chain evidence and ownership server-side.

### Information Disclosure
This is the dominant risk due to guest discovery. Paid post content/images, owner PII (email, wallet,
registration hash, streak), and private media must never reach guests or non-subscribers. Enforced by
route-level projection (locked posts return empty content/null image), `privateResponses` filtering,
`mayReadMedia` on all storage reads, and owner-gated profile fields. The SSR layer only renders the anonymous
projection (loopback + credentials omitted) and only surfaces teaser previews for locked content.
Guarantee: every object-level read must prove subject→object authorization for the exact visibility class.

### Elevation of Privilege / Broken Access Control
No admin surface; the key relationships are author-owns-post and subscriber-pays-creator. Each sensitive read
scopes the DB lookup to the requested object and verifies the caller's ownership/subscription before returning
protected fields. Guarantee: paid content and private media require author identity or an active, payment-verified
subscription; profile owner fields require the viewer to be the profile owner.

### Denial of Service
Authentication attempts are rate-limited (`authAttemptLimiter`). SSR image processing bounds input size
(10 MiB), pixel count, content-type, and uses a 3–4s fetch timeout over loopback only. Guarantee: unauthenticated
discovery/SSR paths must remain bounded in work and must not fetch arbitrary remote origins.
