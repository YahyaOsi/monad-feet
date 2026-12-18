# Live search and AI discovery verification

Checked November 22, 2026, approximately 18:43–18:51 UTC, against
`docs/SEARCH-AND-AI-DISCOVERY.md`.

## Result

**Core public discovery and sampled privacy boundaries pass. The serving site
does not yet match all staged discovery updates.** Homepage Markdown negotiation
and the additional creator/post sitemap are not available in the observed live
responses. This is not an all-green release sign-off.

Only unauthenticated GET and HEAD requests were used, plus a visual capture of
the public feed. No publishing, DNS changes, account sign-in, real credentials,
wallet signatures, transactions, search-console submissions or external scans
were performed. A synthetic cookie/query marker was used solely to test whether
the homepage echoes request input.

## Verified deployment URLs

The deployment service reported a public autoscale deployment with a successful
current build:

- Primary URL reported by the service: `https://monadfeet.social`
- Verified additional URL: `https://mofeet.app`
- Verified additional URL: `https://monad-social-hub.replit.app`

The old primary host's tested pages redirect to `https://mofeet.app`, preserving
the sampled page paths. The generated Replit host remains directly reachable
but emits MoFeet canonical URLs. Numeric profile links also resolve to their
handle-based profile URLs.

Deployment metadata establishes a successful serving deployment, not who
approved it or that every staged change was included. These findings describe
the currently serving snapshot; they do not certify a newly approved publish.
The reference document's statement that redirects have not been activated is
not an accurate description of the observed live old-domain behavior.

## Passing checks

| Area | Live evidence |
| --- | --- |
| Discovery documents | `/robots.txt`, `/sitemap.xml`, `/llms.txt` and `/llms-full.txt` return 200 with appropriate text/XML types on all three verified hosts, following redirects where present. |
| Search versus training | Robots allows the general public crawler group, explicitly disallows GPTBot, ClaudeBot and Applebot-Extended, and does not blanket-block Google-Extended. |
| Public content signal | The discovery documents, homepage, feed, four other marketing pages, sampled profiles and sampled public/paid-preview post pages carry `Content-Signal: search=yes, ai-input=yes, ai-train=no`. |
| Static sitemap | Six canonical MoFeet URLs: `/`, `/creators`, `/chog`, `/docs`, `/roadmap`, `/feed`. No wallet, mint, settings, inbox or app-entrance URLs appear. |
| AI-readable guidance | Both guides describe Monad Mainnet, MON costs, anonymous browsing, exclusive teaser boundaries, paid subscriptions and wallet choices. Training preferences do not grant private access. |
| Canonicals | Homepage, all four other marketing pages, feed, two sampled profiles and three sampled posts have page-specific `https://mofeet.app` canonicals rather than a homepage canonical on every page. |
| Public snippets | Sampled public pages use `index, follow, max-image-preview:large, max-snippet:-1`. |
| Guest feed | `/feed` returns server-generated recent-post links and text without sign-in. A visual capture also showed the working guest feed and guest-access notice. |
| Guest profiles | Profiles discovered through posts `/post/322` and `/post/318` return public profile previews and canonical profile URLs on all three hosts. Sampled HTML did not contain serialized wallet/email/session/settings fields. The anonymous profile API's `walletAddress` compatibility field is null, not a disclosed address. |
| Public posts | `/post/322` and `/post/317` return public post text and creator links without a wallet. The former also returns a public reply preview. |
| Exclusive preview | `/post/318` returns an exclusive-drop subscription prompt and `noindex, follow`. Anonymous post JSON has null original image and transaction hash and no full caption. The six-post anonymous feed sample includes one paid post whose original image, full content and transaction hash are withheld. |
| Private pages | `/settings`, `/messages`, `/mint` and `/app` retain `noindex, follow` and have no Content-Signal on every verified host. Additional canonical-host checks of `/wallet`, `/private-feed` and `/notifications` also retain noindex with no public-content signal. `/profile/me` returns a noindex 404 without a public-content signal. |
| Private API boundary | Anonymous `/api/messages` and `/api/notifications` requests return 401, `private, no-store`, and no public-content signal. |
| Social cards | The marketing card and sampled public/paid-preview post cards return PNG images with dimensions 1200 × 630. No public-content signal is attached to these image responses. |
| Search-agent reachability | Requests identifying as OAI-SearchBot, Claude-SearchBot and PerplexityBot receive a 200 guest feed with the expected public signal and canonical. These are simulated user agents, not evidence of actual provider visits. |

The public content signal on the exclusive post URL applies to its anonymous
preview, not the subscriber-only original. Its noindex policy remains in place;
private member routes do not receive this signal.

## Gaps found

### Homepage Markdown is not live

Observed consistently through all three verified hosts:

| Request | Expected by reference document | Observed |
| --- | --- | --- |
| GET `/`, `Accept: text/markdown` | Markdown, UTF-8 | 200 HTML, UTF-8 |
| GET `/`, `Accept: text/html;q=0.8,text/markdown;q=0.9` | Markdown | 200 HTML |
| HEAD `/`, `Accept: text/markdown` | Markdown metadata, no body | HTML metadata, no body |
| Homepage variation | `Vary: Accept` on HTML and Markdown | No Vary header |
| Markdown caching/security | `public, max-age=300` and `nosniff` | HTML response with `private, max-age=0`; no nosniff header |

Tied preferences and explicitly excluded Markdown return HTML, as intended.
The synthetic cookie/query requests do not echo the marker, and their body
hashes equal the plain request body on each host. This demonstrates independence
for these synthetic inputs only; a real member session was not used. Markdown
content parity cannot be established because no Markdown representation was
returned. HTML fallback remains available.

### Additional creator/post sitemap is not live

The observed robots file advertises only the static `/sitemap.xml`. The current
workspace's discovery source additionally advertises `/sitemaps/public.xml`,
but a live GET to that canonical-host URL returns 404. The original static
sitemap remains valid; this is an unpublished/newer-feature gap, not a failure
of the six-page sitemap. Older-publication scaling is separate existing work.

## Reproduce the key observations

Read-only commands; do not supply authentication cookies or wallet headers:

```sh
curl -sS -L -D - https://mofeet.app/robots.txt
curl -sS -L -D - https://mofeet.app/sitemap.xml
curl -sS -L -D - https://mofeet.app/llms.txt
curl -sS -L -D - https://mofeet.app/llms-full.txt
curl -sS -L -D - -H 'Accept: text/markdown' https://mofeet.app/
curl -sS -L -I -H 'Accept: text/markdown' https://mofeet.app/
curl -sS -L -D - https://mofeet.app/feed
curl -sS -L -D - https://mofeet.app/post/322
curl -sS -L -D - https://mofeet.app/post/318
curl -sS -L -D - https://mofeet.app/settings
curl -sS -L -D - https://mofeet.app/messages
curl -sS -L -D - https://mofeet.app/sitemaps/public.xml
```

Repeat the host-sensitive requests against both other verified URLs to inspect
redirects and canonical consistency. Post/profile examples are a dated sample,
not permanent fixtures or an exhaustive security assessment.

### Repeatable release-parity command

After an owner-approved publish, run the opt-in checker with one or more
deployment URLs that you have independently verified:

```sh
pnpm --filter @workspace/monad-feet run verify:live-discovery -- --url https://verified-deployment.example/
pnpm --filter @workspace/monad-feet run verify:live-discovery -- --url https://verified-host-a.example/ --url https://verified-host-b.example/
```

The command never guesses a host or reads deployment metadata. It makes bounded,
anonymous GET/HEAD requests only; the sole cookie/query values are synthetic
non-authentication markers used to check homepage independence. It does not
publish, sign in, submit scans, or write production data. It reports every
failure separately, including the static sitemap and the staged
`/sitemaps/public.xml` endpoint, and checks homepage negotiation/canonical
parity plus private-page `noindex` and signal separation. It exits nonzero if
any check fails. It accepts at most three URLs and makes at most 48 requests per
URL, with an eight-second timeout and one-megabyte response limit. The local
fixture tests can run without contacting a live site:

```sh
pnpm --filter @workspace/monad-feet run test:live-discovery
```

## Release implications

- Do not describe homepage Markdown or the additional sitemap as live based on
  workspace tests. A later owner-approved publish and read-only recheck are
  needed to establish parity.
- No application code was changed to address the live gaps during this audit.
  Build/typecheck/unit suites were not rerun: they cannot establish what an
  already serving deployment returns, and this change adds only this report.
- Actual indexing, citations and crawler compliance were not established.
  Robots and Content-Signal are preferences, not access controls.
- Sitemap submission through verified Google Search Console and Bing Webmaster
  Tools accounts remains an owner-controlled external action. None was made.
