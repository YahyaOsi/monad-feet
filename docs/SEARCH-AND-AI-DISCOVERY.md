# Search and AI discovery

## Policy

MoFeet welcomes search indexing and AI answer retrieval of public pages.
Model-training rights are reserved. Dedicated GPTBot, ClaudeBot and
Applebot-Extended crawlers are disallowed; search and user-requested retrieval
agents retain the general allow rule. Google-Extended is not blanket-blocked:
its remit includes uses beyond model training.

`Content-Signal: search=yes, ai-input=yes, ai-train=no` expresses a preference,
not a universal standard, a technical barrier, or a guarantee that crawlers
comply. The HTTP signal is emitted only on recognized public page and discovery
document routes. Existing authentication, anonymous share projections, media
authorization and private-page `noindex` remain the actual boundaries.

## Implementation

- Preview and production generate robots and sitemap documents from the same
  source. The sitemap lists the public marketing pages and `/feed`, not `/mint`,
  wallet login, messages, or settings.
- Profile and post links already receive per-page metadata and anonymous
  server-rendered previews. They are discovered through public links; this
  change does not export user records into a new bulk sitemap.
- Existing pre-rendered marketing pages, visible documentation FAQ schema,
  canonical URLs and 1200 × 630 social cards are preserved.
- Organization and application metadata describe MoFeet consistently. The app
  is categorized as social networking; wallet requirements apply to member
  actions rather than anonymous reading.
- The AI-readable guide describes guest browsing, exclusive teaser boundaries,
  paid MON subscriptions and the curated wallet choices.
- Public pages allow full text snippets. Private routes retain `noindex`.

## Intentionally not copied from the supplied guide

- No zero-price offer: subscriptions and on-chain transactions can cost MON.
- No invented `/creator/[username]` route.
- No site-wide homepage canonical replacing profile/post canonicals.
- No FAQ markup detached from the visible FAQ.
- No ten-second crawl delay, obsolete crawler allowlists, keyword stuffing,
  unsupported AI declaration meta tags, or claims of guaranteed ranking.
- No domain cutover, DNS edit, automatic publish, database or membership change.

The registered deployment still reports the old primary domain, with
`https://mofeet.app` among its verified additional domains. Existing staged
MoFeet canonicals are preserved; this work does not activate redirects.

## Verification and release

Run `pnpm test:unit`, the frontend typecheck, and the frontend production build.
Check generated HTML, sitemap and robots responses plus public/private HTTP
signal separation using the production server.

After an owner-approved publish, verify the live responses and submit the
canonical sitemap through verified Google Search Console and Bing Webmaster
Tools accounts. Those are external owner actions, not completed by this code.
Indexing, citations and recommendations remain at each provider's discretion.

## Homepage Markdown negotiation

The homepage has an anonymous Markdown representation generated from the same
public headline, feature descriptions, network notice, spa copy and treatment
prices used by the visible landing page. It does not read cookies, request
queries, member data or APIs. It is not a Markdown export of creator content.

- Send `Accept: text/markdown` to the homepage to request Markdown.
- HTML remains the default for absent Accept, wildcards, unsupported formats and
  tied preferences. Markdown must be explicitly listed and strictly outrank HTML.
- The most specific matching media range determines quality. A specific
  `text/markdown;q=0` cannot be overridden by a positive wildcard. Invalid quality
  values, headers over 8 KiB or more than 64 ranges safely fall back to HTML.
- UTF-8 is the supported charset. Unsupported media parameters do not match;
  accept extensions after the quality parameter do not change representation.
- Both HTML and Markdown responses carry `Vary: Accept`, preserving any other
  Vary tokens (including `*`). Markdown uses `text/markdown; charset=utf-8`,
  `nosniff`, a five-minute public cache lifetime and the existing content signal.
- GET and HEAD select the same representation and Markdown metadata; HEAD has
  no body. Only the exact homepage inside the artifact base path negotiates.
- Development explicitly renders the usual Vite-transformed HTML on fallback:
  Vite's built-in SPA fallback otherwise returns 404 for unsupported Accept
  types or excluded Markdown, unlike the production homepage.
- The production HTML shell retains canonical/social metadata and prerendered
  content. Guides, docs, sitemap, robots, public shares and member routes retain
  their existing response formats and access boundaries.

Repeatable checks after building:

```sh
node artifacts/monad-feet/scripts/check-homepage-http.mjs
# Also check the running managed development preview:
node artifacts/monad-feet/scripts/check-homepage-http.mjs "https://$REPLIT_DEV_DOMAIN/"
```

The script starts and stops temporary production servers at root and a fixture
prefix; the optional URL checks an already running development service. It
checks negotiation, cookies, HEAD metadata, cache variation, existing discovery
documents and production private-page noindex. Unit tests additionally check
existing Vary headers, malformed/bounded Accept values and exact route isolation.
No live accounts, database changes, signatures or wallet transactions are used.

Verification for this change passed the 255-test unit suite, followed by the
eight focused discovery/Markdown tests after the final handler adjustment;
frontend typecheck and production build/prerender passed. All 54 HTTP checks
passed across the managed development preview and production root/prefix
servers. A browser screenshot confirmed the normal homepage still renders.
These are development/build checks, not published-site verification.

### November 22 LLM Scan disposition

| Scan signal | Disposition |
| --- | --- |
| Crawlability, 0/20 | Intentional policy: the report treats blocked dedicated training bots as a failure. Public search/retrieval retains general access; training restrictions remain. |
| Robots.txt, 0/15 | Same policy finding counted again, not a second public-access defect. Do not copy suggested GPTBot/ClaudeBot allow rules. |
| Markdown support, 0/15 | Implemented in preview/build: explicit homepage Markdown negotiation with HTML fallback and HTTP regression checks. Live availability awaits an owner-approved publish and release verification. |
| llms.txt, 15/15 | Already passing in the supplied scan; existing index and full guide preserved. |
| Sitemap, 10/10 | Already passing in the supplied scan; dynamic creator/post sitemap expansion remains separate work. |
| Semantic HTML, 10/10 | Already passing; visible content, headings, browser navigation and HTML metadata preserved. |
| Structured data, 10/10 | Already passing; existing JSON-LD retained, not replaced with the report's generic template. |
| Content signals, 5/5 | Already passing; public-route signal preserved, no unsupported AI meta tags added. |

The scan's 35-point training-policy penalty can remain after release. No score
improvement, ranking, indexing, citation or recommendation is promised. After
an approved publish, the existing live crawler-verification work should also
compare homepage HTML and Markdown with the checks above, including Vary,
content type, HEAD, cookie independence and excluded Markdown quality. Do not
publish or submit another external scan automatically.

## Sources

- OpenAI crawler separation: https://developers.openai.com/api/docs/bots
- Google AI features and SEO: https://developers.google.com/search/docs/appearance/ai-features
- Content Signals scope and limitations: https://contentsignals.org/
