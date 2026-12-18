# Testing

## Repeatable repository checks

From the repository root:

```sh
pnpm run typecheck
pnpm run test:unit
pnpm run check:docs
pnpm run check:security
```

`test:unit` runs the explicit allowlist in
[`run-unit-tests.mjs`](run-unit-tests.mjs), with the database URL replaced by an
unreachable credential-free localhost endpoint and database integration tests
disabled. It uses the existing `tsx` dependency
and Node's test runner. No funded wallet is required.

See [verification boundaries](../../docs/VERIFICATION.md) for what these checks
do and do not establish. Database suites are separate and require an isolated
disposable database; never aim them at production.

`walletSessionRotation.test.mjs` runs the real authentication handlers with an
isolated database and mocked signature provider to verify token rotation,
replay rejection, concurrent claims, failure rollback, logout and malformed
cookie rejection. This is not evidence of real-wallet signature verification.

`check:security` queries the dependency advisory service and fails for any
reported severity. It requires network access and is separate from the
fixture-only test suite.

## Isolated wallet UI fixtures

See [Daily Drops and Shields](../../docs/DAILY-DROPS-AND-SHIELDS.md) for the
operator scheduling command, reward boundaries and opt-in isolated database suite.
The same isolated suite covers [Mint Checklist](../../docs/MINT-CHECKLIST.md)
evidence gates, historical activity and referral exclusions.

See [clean checkout verification](../../docs/CLEAN-CHECKOUT.md) for the opt-in
fresh-source harness, disposable development database and local proxy checks.

The [HTTPS and wallet abuse review](../../docs/HTTPS-WALLET-ABUSE-REVIEW.md)
records production header observations separately from local proxy and limiter
tests. `authAbuseControls.test.ts` uses only a local HTTP server and in-memory
counters; it does not generate production authentication traffic.

These files are test-only. Never import them into the application, publish them as app assets, or install an authentication bypass.

- `monad-feet-browser-wallet.js`: inject with Playwright before navigating. It provides an injected/EIP-6963 wallet with a fixture identity, deliberately invalid signatures, and defaults to rejecting transaction prompts. The simulated wallet permission survives reloads in the same tab.
- `monad-feet-fixtures.mjs`: import `installMonadFeetFixtures(context, origin)` into a Node-based Playwright test and call it before navigation. It mocks authentication and app APIs. Inspect its returned state to control reward-verification outcomes.

Use them together. Fixture signatures must never be sent to the real authentication API. Do not substitute a real wallet key or a funded address.

For social wallet tests, install `installSocialWallet(context)` instead of injecting the browser script directly. It supplies the pinned registry runtime captured via a read-only RPC call and checked against the app's deployed runtime hash. The registry guard still runs in the app. Do not serve the fixture runtime or test script as app assets.

Register routes that abort external origins and fulfill every `/api` request before opening MoFeet. Connect the injected MetaMask option through the usual wallet picker. Keep the default rejection mode to test cancellation. For the success case, explicitly call `window.__MF_TEST_WALLET__.setTransactionMode("accept")` after loading the page. Only zero-value calls for registration, post creation or likes to the fixture registry can receive a synthetic receipt. Raw transactions and batch sends are always refused. Use `attempts` to assert retry never prompts twice and `hashes` to assert which fake receipts were produced. Neither value represents a blockchain transaction.

These test user-interface behavior only, not cryptographic authentication, contract execution, payment settlement, or real database authorization. Keep mocked UI results separate from backend and chain evidence.

For community checks, opt in with `installMonadFeetFixtures(context, origin, { community: true })`.
It returns `community` state for comments, notification links and weekly digest,
daily claims, cutoff profiles and chain events. Use a matching browser clock
when testing `community.now` across UTC midnight. Set `commentFailure` to a
method or `eventFailure` to `true` to test recovery. API interception remains
fail closed; these responses are not live account evidence.

The fixture action fees are 1.43/14.3/143 MON, initial points 5/7/15, and daily limits ten each.