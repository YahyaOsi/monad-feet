# MoFeet domain cutover

## Status: canonical URLs live; redirect approved and awaiting Publish

On November 18, 2026, Publishing metadata identified `monadfeet.social` as
primary and `mofeet.app` as an additional URL of the same successful public
deployment. Both hosts passed HTTPS certificate validation and returned HTTP
200 for `/`, `/feed`, `/mint`, `/profile/1` and `/post/1`, without a domain
redirect. Both landing pages still declared the old canonical URL.
An HTTP 200 from a SPA fallback does not prove that a post exists or that the
latest Mint Checklist is deployed.

The live site now uses `https://mofeet.app` for canonical URLs, social cards,
and the sitemap. The owner confirmed the new host worked and approved the
redirect. The release code enables the tested 301, but the live old host
still returned 200 before this release was published. Replit Publishing
metadata still listed the old domain as primary. No DNS or Publishing
settings were changed by this task.

## Approval and launch gates

1. Owner confirms the existing `mofeet.app` domain in Publishing and approves
   making it primary. Retain the old domain on the same deployment. No purchase,
   database recreation, storage copy or contract change is required.
2. The owner of the existing WalletConnect project must confirm the new host is
   allowed in that project's origin/listing settings, retaining the old host
   during transition. The owner confirmed the new host is allowed. The provider
   settings were not independently inspected; real sign in remains a launch gate.
3. Review pending schema changes from other accepted work in Publish. This
   domain task introduces no database/schema changes. Keep the same production
   database, storage bucket, chain and contract configuration.
4. Publish the canonical changes with redirects still disabled. Verify real
   content, sitemap, X cards, public discovery and `/mint` on the new host.
5. Test a fresh wallet sign in on `mofeet.app`, with approval and an owner supplied
   test account. Do not migrate cookies or sign challenges from the old origin.
   Confirm account history and subscriptions without a payment or chain write.
6. The owner approved activation and the release now enables
   `DOMAIN_CUTOVER_APPROVED`. Publish that release, then recheck the old-host
   301, path/query preservation, and final responses on both hostnames.
   Do not configure a competing registrar redirect or remove the old domain.

## Redirect and privacy behavior

Only GET/HEAD requests to the exact old host redirect. Paths are preserved.
Known feed views, post/profile action intents and validated local sign in
return destinations survive. All other query parameters are dropped, including
OAuth codes, tokens, signatures and bypass tokens. An explicit empty fragment
prevents the browser inheriting a source fragment token. Referrer policy is
`no-referrer`; redirects use `no-store` to reduce rollback caching risk.

API traffic, asset loads, auth callbacks and mutation requests do not redirect.
They retain the existing host behavior rather than forwarding credentials or
request bodies to another origin. The new host and preview never redirect.
Forwarded-host headers are not trusted for domain selection.

Wallet challenge verification stays same-origin. Session cookies remain
host-only, HttpOnly, SameSite=Lax and Secure in production. The new host needs
a fresh wallet sign in and a fresh analytics-consent choice. Browser-local
preferences, unsigned drafts and pending recovery state do not automatically
move between domains; recover unfinished work on the old host before cutover.

## Evidence and outstanding checks

172 unit tests passed, including domain filtering, query sanitization,
historical numeric URLs, source fragments, origin-bound wallet challenges,
SEO and existing share privacy. Frontend type checks and the production
prerender build passed. The built production web server returned 301 for
old-host feed, profile, post, mint and sitemap requests, retained a valid
feed view and omitted the test token. It served mint directly on the new host
and did not redirect a POST request. These were local HTTP checks.

Live checks on the new host verified HTTPS, canonical tags, X card markup and
the generated card image, the sitemap, API health, public feed and mint, an
existing post, and a numeric profile link resolving to its current handle.

After authenticated access became available, the read-only production baseline
on November 18, 2026 showed 61 users, 301 posts, 30 subscription records,
178 invite codes, 61 streak records and 152792 total points. Subscription record
counts do not imply that every subscription is currently active. No individual
member data was copied and no rows were changed.

The same totals were observed again after the canonical release was live.
Aggregate counts do not prove per-member continuity. The owner confirmed the
new host worked; no independent signed-in check or post-redirect production
check was performed here.

## Rollback before and after activation

Keep both domain attachments and existing DNS. Disable the redirect flag and
republish first; confirm the old host no longer redirects. Restore the old
canonical/site URL and primary designation only if needed, then republish.
Never introduce a reverse redirect while the forward redirect may be cached:
that can loop. Keep the new host serving during rollback because some clients
may cache a permanent redirect despite cache headers.

Do not restore or reset database contents as part of a domain rollback.
Keep all member activity generated on either host. Existing old-host sessions
can continue until expiration; new-host users may need to sign in again on
the old host. This procedure does not change contract history or paid access.
