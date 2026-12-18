# Combined leaderboard performance

## Result

The all-time leaderboard, personal rank and Discover share successful contract
balance reads within one API process. A cold refresh uses sequential aggregate
reads of up to 16 wallets rather than a separate RPC request for every wallet.
Concurrent callers join the same refresh. Weekly rankings do not read lifetime
contract points.

No scoring policy changed: all-time adds the two ledgers, weekly remains
app-only, and an unavailable balance must never become zero or an authoritative
app-only all-time rank.

## Measurements

These are development observations from November 20, 2026, not production
latency guarantees.

- A real-RPC check with 64 synthetic wallets and two simultaneous callers
  returned 64 verified balances to each caller in 920 ms; a subsequent cached
  read rounded to 0 ms. This measured real reads, not signatures or transactions.
- A final preview smoke check with five development accounts returned the
  all-time list in approximately 430 ms and weekly in 14 ms, including the HTTP
  request. Combined arithmetic was checked; anonymous personal-rank requests
  correctly returned 401.
- An earlier read failure exposed HTTP 429 in the nested RPC error. The new
  classified logging retains error names and numeric status/code only, not
  addresses, calldata or full provider messages.

The repeatable benchmark below uses **in-memory synthetic registered balances**
and a fixed **25 ms simulated latency per remote call**. It does not contact a
provider or database. Eight concurrent cold callers use the same wallet set.
The baseline models the former independent eight-wide wallet reader.

| Members | Baseline calls | Aggregate calls | Baseline ms | Shared cold ms | Warm ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 64 | 512 | 4 | 215 | 104 | 0 |
| 256 | 2,048 | 16 | 812 | 405 | 0 |
| 1,024 | 8,192 | 64 | 3,244 | 1,629 | 1 |

Every case asserted one refresh, at most one active aggregate call, matching
results for all callers and zero additional remote calls for the warm read.
The baseline has no simulated rate limits, so it does not measure the extra
failures or retries real request pressure can cause.

Run:

```sh
pnpm --filter @workspace/scripts exec tsx testing/leaderboard-performance.mjs
```

## Bounds and failure handling

- Successful per-wallet values expire after 30 seconds.
- All callers have a 10-second contract-refresh wait budget. Database query
  time is separate; this is not a total HTTP or database statement timeout.
- A refresh stops starting additional aggregate batches after its 8-second
  work budget. A transport call already running is allowed to drain.
- Ranking traffic uses an isolated read-only transport with a 3-second request
  timeout and one transport retry. Payment and transaction-recovery transports
  were not changed.
- A failed refresh starts a 3-second backoff instead of an immediate retry
  storm. Previously verified partial successes retain their ordinary TTL.
- A timed-out caller does not release the shared lock while transport work is
  still running. Later callers join it rather than launching overlapping work.
- Missing, expired or failed values yield an explicit unavailable response.
  Successful unregistered reads and actual zero balances remain numeric zero.

The cache and deduplication are process-local. Multiple published API instances
do not share this lock. Very large memberships or a provider outage can still
produce a bounded unavailable result; these checks do not promise unlimited
scale or production RPC availability.

## Verification evidence

The prior integrated verification remains valid for the unchanged scoring and
route logic:

- Fourteen focused cache/point checks passed, including shared cold refreshes,
  overlapping wallet sets, backoff and recovery, expired-value rejection,
  bounded fan-out, aggregate result validation, timeout lock retention and
  stopping new work when the budget is exhausted.
- The opt-in database integration test passed: weekly list and rank made zero
  contract-reader calls; all-time list and personal rank matched; a real zero
  contribution remained valid; a larger contract balance changed ordering
  consistently; a failed source returned 503 for list and rank while weekly
  remained available.
- Whole-workspace types, production build and the final preview service startup
  checks passed. The new benchmark adds no runtime application behavior.

The existing final release-readiness task covers production follow-through
after an owner-approved publish. Nothing here publishes, migrates data or
submits an on-chain transaction.
