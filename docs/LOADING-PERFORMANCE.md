# Loading and navigation

## Delivered

MoFeet uses shared, accessible layout placeholders for routes, posts, profiles,
conversation lists, message threads, wallet values and rankings. Decorative
shimmer and startup animation respect reduced motion. Loading regions announce
their purpose and reserve space rather than presenting an empty screen.

Slow network reads explain the delay; feed, post and profile reads offer retry.
Wallet sign-in has separate instructions and never automatically requests a
second signature. Changing between network and signing phases resets the slow
notice timer.

Member routes are loaded on demand. Public information pages still prerender.
The navigation shell remains outside the route loading boundary. Existing
wallet-scoped query keys, cache clearing on account changes, public/private
projections, publication checks and saved transaction recovery remain in place.
No longer freshness interval was introduced for paid access.

Opening an unlocked post previously started two initial comments requests from
separate effects. One effect now owns initial loading and polling, with cleanup
that rejects results after the viewer, post or access changes. Retry remains a
read, not a comment submission.

## Evidence and limits

Development observations on November 20, 2026:

| Measure | Before | After |
| --- | --- | --- |
| Main production entry, minified, uncompressed | Approximately 1.48 MB | 1,147.01 kB |
| Main production entry, gzip | Not retained | 354.82 kB |
| Initial comments reads per effect cycle | Two | One |
| Public information routes prerendered | Six | Six |

The main entry is approximately 23% smaller. This is **not** the total wallet
bundle size or a promise that every page is 23% faster. Wallet SDK chunks remain
large and Vite still reports its chunk-size warning. Loading a deferred route
for the first time requires its chunk; later imports reuse the loaded module.
React development Strict Mode can deliberately rerun effects, so the comments
counts describe the application effect cycle, not a claimed browser trace.

Frontend type checking and the final production build/prerender passed.
The final build completed in approximately 49 seconds on the development host;
build time is not page rendering time.

Representative measured API timings and cold/warm ranking benchmarks are
recorded separately in `LEADERBOARD-PERFORMANCE.md`; those are server
observations, not client navigation or first-paint measurements.

Constrained-device first paint, cold/warm rendering and full authenticated
navigation timing were not established by this work. Native Safari and physical
device verification are not claimed passed. The owner requested completion
without further Safari verification. No artificial network waits, real
transactions, production migrations or publishing were performed.
