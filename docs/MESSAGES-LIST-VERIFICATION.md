# Messages-list verification

## Result — November 18, 2026

No current reproducible HTTP 500 was established. The current SQL already
orders ranked messages by `r.created_at DESC, r.id DESC`, not the invalid
`r.last_at` reference. No runtime query or schema change was justified.

## Production observations

A read-only deployment investigation at approximately 16:25 UTC reported:

* Current public autoscale build successful at 13:43:44 UTC.
* Between midnight and 13:44, conversation-list endpoint metrics reported
  39 requests, one 4xx and zero 5xx. Available logs included a 200 response at
  12:54:13 UTC; earlier successful requests were also observed.
* From 13:44 through 16:25, no DM endpoint traffic was observed. Route-filtered
  and error-level logs were empty and not truncated. This is **not** proof
  that the latest build's authenticated query has run successfully.
* An unauthenticated live request returned 401 `AUTH_REQUIRED`. It did not
  execute the conversation-list SQL.
* Bounded historical searches did not recover the alleged SQL error.
  Older/differently formatted failures cannot be ruled out. One historical
  endpoint-metrics request was unavailable.

Production database access remained blocked by missing authenticated access.
No credentials were sought, no production rows or schema were modified, and no
missing-column diagnosis was inferred from unavailable evidence.

## Current-code regression evidence

The existing PostgreSQL test intentionally reconstructs the old alias query.
It fails with SQLSTATE 42703 referencing `r.last_at`, while the current query
executes successfully. This demonstrates a local regression case, not proof of
the historical production incident's exact cause.

Added an explicit signed-member empty-inbox assertion. The expanded suite
passed all 11 tests, including:

* Empty and populated lists; sent/received and participant-only visibility.
* Stable ordering when timestamps tie and correct unread counts.
* Mute flags, hidden entries, restored conversations after a new message.
* Caller-only hiding without erasing either participant's history.
* Subscription expiry, blocked users and paid-content redaction.
* Signed identity, same-origin controls and invalid IDs.
* Notification failure rollback and realtime delivery only after commit.

Reproduce:

```sh
RUN_DATABASE_TESTS=1 node scripts/testing/run-isolated-db-test.mjs artifacts/api-server/src/lib/dmConversations.integration.test.mjs
```

The runner creates an empty disposable development database. The suite uses
real route handlers, authentication middleware and PostgreSQL with temporary
tables and rollback; it is not a production HTTP test. The disposable database
was removed after the run. No browser run was needed for this test-only change.

## Remaining live verification

Once authenticated production access is available, verify the latest deployed
build with an authorized member who has messages and one with an empty inbox.
Do not impersonate another member or seed production just to obtain evidence.
Read-only schema inspection should compare actual required columns if a new
failure appears; capture the underlying SQL error before proposing a fix.

This work did not publish anything. A future runtime fix, if demonstrated,
would need validation and an owner-initiated Publish before it affected the
live app. The new regression test itself requires no production deployment.
