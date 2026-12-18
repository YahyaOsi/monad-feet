# Daily Drops and Streak Shields

## Member rules

Discovery and Daily show a free UTC Daily Drop. A scheduled selection features
one verified public post. If no eligible feature is set, up to three recent
verified public posts qualify; the card labels these distinctly from paid
Exclusive Drops. With no eligible posts, the card shows an empty state and
does not invent content.

Members select a public teaser they have read and complete the Drop once per
UTC day. This is a member acknowledgement, not proof of human attention.
The server checks the current day, current public selection and verified
membership. A unique reward claim with zero points and zero invitations
records completion. Duplicate submissions are idempotent. A selection that
changes before submission produces a refresh prompt rather than a false claim.
Guests can read public teasers and creator pages and return after signing in.

Drops do not earn Shields or points. The existing optional onchain check in
still requires gas and a verified receipt.

## Shield accounting

* Seven distinct actual UTC check in days earn one free Shield.
* Check in days do not need to be consecutive to earn it.
* Hold at most one. No additional Shield progress is banked while it is held.
* On returning after exactly one missed UTC day, the Shield is consumed
  automatically. The return check in starts progress toward the next Shield.
* Two or more missed days break continuity; the unused Shield remains held.
* Protected streak counts actual check in days in the protected run, not the
  bridged day. Actual days and bridged days are reported separately.
* The Shield changes neither the onchain streak nor reward and milestone
  calculations. It creates no receipt, points, invitation, badge or mint progress.

History is derived only from trusted check in receipt claims, deduplicated by
UTC day across contracts. An old `streaks.currentStreak` counter alone is not
evidence of actual days. Genuine historical balances and streak counters remain
untouched. Existing verified days are eligible, so members do not have to start
earning a Shield from zero.

Receipt settlement and Shield reconciliation share the existing member row
lock and database transaction. Late receipts are replayed in UTC order: if a
genuine receipt fills a previously bridged day, that day becomes actual and the
Shield history is recomputed. Existing receipt idempotency still prevents a
second reward. Status reads reconcile historical claims under that same lock.

Do not use protected streak or bridged days as eligibility inputs to future
reward, invite or mint systems. Those must read actual verified history.

## Scheduling a feature

The operator with workspace database access can run:

```sh
pnpm --filter @workspace/scripts schedule-daily-drop 2026-12-01 123
```

Replace the date and post ID. The command accepts only a future UTC date and a
published public post with verified chain evidence. Repeating the command
updates that future date. There is no public scheduling API and no default
member administrator. The command uses the configured workspace database;
running it here does not schedule a production feature.

For production curation, the owner can set a future `daily_drops` record in the
authorized production data management interface after reviewing the date and
public post evidence. Do not substitute credentials, add a public write route,
or run this development command with a production connection.

## Release and rollback

Development received two additive tables, `daily_drops` and `streak_shields`.
No existing member records were rewritten and no production migration ran.
Publishing must include these schema additions through the normal schema
review before code that uses them serves traffic. No startup or build DDL was
added. Keep the tables and all receipts if rolling application code back;
do not delete reward history to disable the feature.

## Verification

* Unit checks cover earning, inventory cap, missed days, UTC boundaries,
  inactivity, duplicate days, late recovery and replenishment.
* The opt-in integration suite runs real handlers and settlement against a
  disposable schema. It covers safe fallback, feature selection, guest and
  origin rejection, stale day rejection, paid selection rejection, concurrent
  completion, concurrent receipt replay, reward totals and late recovery.
* Receipt fixtures are synthetic, not new chain transactions.
* The full unit suite passed 161 tests before the additional analytics assertion;
  the final focused run passed the database suite and all seven analytics tests.
  Workspace type checks and the frontend production build passed.
* Live guest screenshots at 390 and 1280 pixels showed the empty selection
  safely with no layout overflow or runtime errors. The development database
  had no eligible public posts for these captures.
* The simulated-wallet browser run did not return a verdict and was cancelled
  after extended waiting. Signed in completion, reload and Shield presentation
  therefore have source/type checks and isolated API coverage, but no completed
  browser verification. Do not describe them as browser-tested.

```sh
pnpm run test:unit
RUN_DATABASE_TESTS=1 pnpm --filter @workspace/scripts exec tsx --test \
  ../artifacts/api-server/src/lib/dailyDrops.integration.test.mjs
```

Never run the integration suite against production. The suite cleans up its
own empty fixture schema and never copies real member rows.

The `checkin_completed` browser analytics event is sent only after successful
settlement/recovery and existing analytics consent. It has no account, wallet,
transaction, signature or payment properties. Like other browser engagement
events, it is not an audited count of unique chain receipts.
