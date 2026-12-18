# Community interactions verification

## Changes

Failed comment and reply submissions now preserve the draft and allow a retry.
A rejected delete leaves the thread intact and shows an error. After an
acknowledged delete, the page refreshes the thread. If refreshing fails, the
local view still promotes direct replies to the deleted comment's parent and
keeps deeper replies attached to their existing parents.

The opt-in community browser fixture intercepts APIs locally and models two
profile badge outcomes, reply trees, notifications, daily bonus rollover and
live events. Unhandled API requests fail closed instead of reaching the real
server. The fixture is not part of the running app.

## Browser results

An isolated desktop browser session (1280×800, UTC) passed:

* Reply notification body opened its post. The actor link opened the actor's
  canonical profile instead.
* Weekly sharing opened an intercepted X intent containing rank #3, the four-day
  streak, one new subscriber, 1,234 points, and an invitation mentioning
  `@mofeetapp`. Nothing was posted.
* Sibling and deep replies rendered under the correct parents. A rejected
  delete left the tree unchanged; a successful delete promoted direct replies
  and kept descendants. Failed top-level and nested submissions kept their
  drafts, and retries posted once.
* The profile with a supplied Early Beta User badge displayed it; the
  profile registered at the cutoff did not receive a badge in the fixture.
* Claiming removed the bonus button. Revisiting on the same day stayed
  claimed. Advancing the fixture and browser clocks through 00:00 UTC
  refreshed the task without a page reload and allowed one new claim.
* Live event polling updated the row and deduplicated repeated events. An
  outage retained the last successful list, showed an error and hid “Live.”
  Retry restored the normal state.

This proves UI behavior against synthetic data, not real wallet sign-in or
live account behavior. The shared fixture clock now also drives the companion
spa panel's displayed day during community runs. Optional APIs outside this
test still return fixture 501s. No sends, production writes or publishing.

## Backend results

The isolated PostgreSQL suites exercised comment hierarchy and promotion,
all twelve daily tasks, the cutoff badge rule and reward replay. Four
concurrent daily claim requests wrote one claim and one points award.
At UTC midnight a different task started unclaimed and awarded points once.
The cutoff check used actual server badge logic, separate from browser
rendering. Existing presence, leaderboard, notification SQL and points-only X
reward checks also passed.

```sh
RUN_DATABASE_TESTS=1 node scripts/testing/run-isolated-db-test.mjs \
  artifacts/api-server/src/lib/communityUpdates.integration.test.mjs \
  artifacts/api-server/src/lib/community.integration.test.mjs \
  artifacts/api-server/src/lib/appUpdates.integration.test.mjs
node --test scripts/testing/community-fixture.test.mjs
pnpm --filter @workspace/monad-feet typecheck
```

Run the database command only with a development connection that can create a
disposable database. Fixtures do not grant auth access in the actual app.
An authenticated live browser pass would need an authorized member account;
it was not performed.
