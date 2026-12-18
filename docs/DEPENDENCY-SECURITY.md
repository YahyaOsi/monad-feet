# Dependency security maintenance

## Current assessment, November 18, 2026

**An unresolved high severity advisory remains.** Both the fresh OSV dependency
scan and `pnpm audit` report GHSA-fc5q-39xc-vjpf / CVE-2026-112366 for Picomatch
2.3.2, 4.0.4 and 4.0.7. These are three affected versions of one advisory,
not the historical 17 or 117 findings, and not evidence of an active exploit.
The registry's latest Picomatch was 4.0.7 and the advisory's patched range was
`<0.0.0`, indicating no published fixed release in that audit.

Compatible parent updates cannot resolve this advisory while the newest
Picomatch is still affected. Latest micromatch 4.0.8 and anymatch 3.1.3 retain
the old major. A blind Vite or wagmi major upgrade, replacement of the wallet
stack, or an unreviewed regex-parser patch would introduce unrelated behavior
changes without a verified fixed release. No version overrides, package
versions, lockfile entries or advisory suppressions were changed.

### Exposure and mitigation boundaries

* Development/build exposure: Vite/tinyglobby, sandbox fast-glob/micromatch and
  code-generation tools retain affected packages. Use trusted source/config
  inputs only; do not expose development servers publicly or introduce
  user-supplied glob patterns. This is an operational limitation, not a fix.
* Production-declared wallet path: RainbowKit → wagmi → WalletConnect/Reown →
  unstorage → anymatch → Picomatch. A production dependency declaration alone
  does not establish that the code ships to browsers.
* A fresh production browser module graph contained **zero rendered modules**
  from picomatch, micromatch, anymatch, tinyglobby or fast-glob. Run
  `PORT=22664 BASE_PATH=/ node scripts/testing/audit-runtime-globs.mjs`
  to repeat this check. It builds in memory without writing deployment assets.
* The generated API server and Pino worker source maps contained no sources
  from those matching packages. App-owned frontend/API source has no direct
  glob-matcher use. This evidence does not cover arbitrary external tools,
  later dependency changes, or all possible dynamic imports.

No attacker-controlled runtime glob path was demonstrated. Do not relabel
the advisory as fixed or suppress it on the basis of this reachability result.
The existing `check:security` gate intentionally still fails on the finding.
Once an upstream fix is published, update compatible parents or a supported
same-major override and repeat audits and compatibility checks.

### Verification

All 172 unit tests passed, including QR zero-border compatibility, Coinbase
typed-data validation, Reown schemas, registration recovery and publication
receipt handling. Workspace type checks, web prerender build and API build
passed. All 14 isolated real-database privacy checks passed, with no production
data writes or real wallet transactions. The browser graph check passed.

The October results below remain historical; they do not describe the current
advisory state. No production publish was performed by this maintenance task.

## Comprehensive remediation, October 25, 2026

Following the full security scan, the remaining dependency findings were
remediated and the session-cookie warning was addressed through explicit
server-side token generation and atomic session rotation.

Fresh automated results:

- Dependency audit: zero findings at every severity.
- Static code scan: zero findings; scan did not report incomplete coverage.
- Privacy/data-flow scan: zero findings.
- Full workspace TypeScript check and all three production builds passed.
- Fixture suite: 139 tests passed, none failed or skipped.
- Frozen-lockfile installation passed.

These results apply to the development source/lockfile, not an independently
audited deployment or smart-contract system. Automated clean results do not
establish that no vulnerabilities exist.

The changes include upgrading Orval within v8, patching vulnerable runtime
and build dependencies, and removing obsolete transitive dependencies.
The generated clients were regenerated with explicit React Query v5 output.
The OpenAPI schema itself was not changed.

Session tokens are now generated directly in the verification route using
cryptographic randomness, rather than returned from request-dependent
verification code. Challenge consumption, new-session storage and old-session
revocation commit or roll back together. Failed verification never issues a
cookie, and cookie serialization rejects malformed token values.

Regression tests exercise rejection, challenge replay, concurrent verification,
rotation rollback, logout, and cookie injection, using a mocked signature
provider and in-memory database. They do not claim real-wallet signing or
production-database validation.

Use `pnpm run check:security` to fail on any dependency advisory, including low
severity. The prepared workflow template includes that check; the documented
GitHub workflow activation restriction remains separate from local results.

## Earlier targeted remediation

The October 25, 2026 maintenance updates address 18 reported findings across
seven dependency packages. The table below records that earlier package group;
the comprehensive follow-up above also covers the remaining scanned findings.

| Package | Locked patched version |
| --- | --- |
| body-parser | 2.4.0 |
| Vite | 7.3.7 |
| follow-redirects | 1.16.1 |
| markdown-it | 14.3.3 |
| Zod | 4.6.7 |
| Hono | 4.13.13 |
| fast-uri | 3.1.9 |

## Resolution and compatibility

Security overrides are kept in the root `package.json`, alongside the existing
React and `cuer > qr` pins. This pnpm configuration gives root manifest overrides
precedence over the separate workspace overrides; inspect the lockfile's
`overrides` section when changing them.

The Vite and Zod catalog entries also require patched versions. Zod's advisory
has no patched v3 release, so all copies are resolved to the patched v4 release
rather than retaining vulnerable legacy copies.

Coinbase CDP SDK 1.48.2 uses a v3-only single-argument `z.record` call for typed
data criteria. A small, tracked pnpm patch adds the explicit string-key schema
to its source and both shipped JavaScript formats. This syntax is valid in
both Zod 3 and 4. The patch does not bypass validation or change which
typed-data records are accepted.

Keep `patches/@coinbase__cdp-sdk@1.48.2.patch` with the package manifest and
lockfile. Frozen installations apply and verify that patch automatically.
When updating the SDK, re-evaluate whether upstream still needs it.

## Reproducible checks

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run test:unit
pnpm run check:security
```

The unit suite includes security-floor checks for every locked copy of the
seven packages and focused regressions covering:

- Coinbase typed-data acceptance and rejection in ESM and CommonJS.
- Reown wallet network and theme validation.
- RainbowKit's zero-border QR encoding.
- Early rejection of oversized, length-constrained Zod arrays.

These tests use local schemas and fixtures, not funded wallets or real signing.
Future audits may find newly disclosed advisories and must fail rather than
suppress them. The clean automated results above are not an independent
security audit.
