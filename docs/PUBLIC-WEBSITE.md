# Public website, app entrance, and search

The public website remains available at `/`, including to connected members.
Wallet sign-in and first-time joining start at `/app`. Branding links return to
`/` without signing anyone out. Members-only routes send unsigned visitors to
`/app`; shared public profiles and public posts remain guest-readable.

The same wallet signs in returning members or begins registration for new
members. An unused invite or verified CHOG Genesis ownership is still required
for admission. Signature failures and account lookup failures never grant
membership or automatically create an account.

Sign-in actions on shared posts and profiles open a fresh `/app` document with
a validated public-share return destination. This intentionally releases old
modal/focus locks and connector UI rather than carrying them into login.
Wallet hydration is deferred until mount so it does not update RainbowKit's
connection dialog during rendering.

## Search-ready public pages

The production build renders the actual React pages for:

- `/`
- `/creators`
- `/chog`
- `/docs`
- `/roadmap`

Their initial HTML contains page content, one title, a description, a canonical
URL, Open Graph and Twitter metadata, and structured site/page data. The build
uses the same page components and content as the browser; there is no separate
bot-only version. The build must fail if pre-rendering is incomplete.

`scripts/prerender.mjs` runs after Vite builds. Production rewrites route each
public URL to its pre-rendered file. `/app` and member pages use non-indexable
shells; public shared links use a separate shell so the original homepage
canonical is never incorrectly attached to them.

The prerender loader uses its own temporary Vite cache. It must not reuse the
running preview server's cache, because different optimizer configurations can
invalidate dependency assets referenced by existing browser sessions.

Shared profile and post data is not included in the static build or sitemap.
Guest-safe public data still loads through the API. Paid posts are marked
non-indexable after lookup, and API/image authorization remains the real
privacy boundary. A robots directive is not access control.

The sitemap is generated from the public page metadata, without fabricated
modification dates. Metadata uses the verified published domain, not a workspace
preview address. When changing the primary domain, obtain it through deployment
metadata and update the shared SEO configuration.

`/llms.txt` provides concise current project facts and official source links.
`/llms-full.txt` includes every public documentation section, foot spa details,
and the roadmap with current, historical and planned milestones clearly marked.
Both are generated from the same public documentation used on the website.
Vite serves them as plain text in development; the production build writes real
static text files. These are discovery aids, not a guarantee that an AI service
will fetch them, update its cached answer, or cite the project.

## Validation

```sh
pnpm run typecheck
pnpm run test:unit
PORT=22664 BASE_PATH=/ pnpm --filter @workspace/monad-feet run build
```

Inspect the generated `dist/public/` marketing HTML without executing JavaScript. Confirm
that every public page has its own heading, canonical and metadata, and that
the built sitemap, robots file, social image and brand icon exist.

The web service serves `/feed`, `/profile/:username` and `/post/:id` as
readable HTML before JavaScript starts. Numeric profile links resolve to the
current unambiguous username, or remain numeric for reserved or ambiguous
legacy handles. Profile and post X cards are PNGs under `/share-card/`.
The web service requests only anonymous data from the API on port 8080 and
never forwards cookies on those reads. Cards show managed public avatars and
approved managed teaser images; off-site avatars are not fetched server-side.

For an existing database, the additive `lib/db/creator-discovery.sql` migration
must be in place before the new API starts. It does not change existing
publication commitments. Use the established schema release process; do not
copy development fixtures or payment records into production.

## Publishing and Google

Code changes do not update the published site until it is published again.
After publishing, confirm that the public routes, `/robots.txt`,
`/sitemap.xml`, `/social-card.png`, and `/favicon.svg` are accessible.

Google Search Console is optional but recommended to verify ownership, submit
the sitemap, inspect URLs, request re-indexing, and monitor impressions/clicks.
Ownership verification and indexing requests require the site's owner.
Never request account passwords or credentials in chat.

Google controls indexing, rankings, sitelinks and the final title/snippet.
Accurate descriptive metadata improves eligibility and presentation; it cannot
guarantee a first-place result or a particular snippet. Broad terms such as
“crypto” and “NFT” are competitive; content here targets the actual Monad
creator product rather than stuffing unrelated keywords or promising income.
