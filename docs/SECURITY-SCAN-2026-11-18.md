# Current security scan

## Status

The three inline scanners completed on November 18, 2026. The dependency
scanner timestamp was 11:03:39 UTC. This report is a current workspace
snapshot, not a security certification or a scan of production state.

The full tracked Security Center scan was requested separately and created
the project task named **Security scan**. At the time of this report it remained
queued by the project concurrency limit. Its ten-minute wait timed out without
cancelling the scan. Do not describe that tracked scan as completed; review its
findings when it runs. Do not start a duplicate while it is queued.

Guest discovery was waiting to merge during this scan. This report does not
cover its unmerged changes. Reassess changed paths after that merge.

| Scanner | Status | Critical | High | Moderate | Low |
| --- | --- | --- | --- | --- | --- |
| Dependency audit (OSV) | Completed | 0 | 3 | 0 | 0 |
| Static code scan | Completed, not marked incomplete | 0 | 0 | 0 | 0 |
| Privacy dataflow scan | Completed | 0 | 0 | 0 | 1 |
| Tracked Security Center scan | Queued | Not available | Not available | Not available | Not available |

## High priority: Picomatch

The dependency scanner reported the same advisory against three resolved
versions in `pnpm-lock.yaml`:

* `picomatch@2.3.2`
* `picomatch@4.0.4`
* `picomatch@4.0.7`

Advisory: **GHSA-fc5q-39xc-vjpf**, alias **CVE-2026-112366**.
The scanner describes regular expression denial of service through repeated
single-branch extglob patterns, potentially blocking the JavaScript event loop.
It reports versions through 4.0.7 as affected.

These are three affected package-version entries for one advisory, not three
independent exploits. The old lists of 17 or 117 findings are not current counts.
No exploit was run against the app, development server or production site.

Dependency tracing with `pnpm -r why picomatch` identified both development
tooling and a production-declared frontend dependency path:

* Vite and tinyglobby bring in Picomatch 4.0.4.
* The sandbox's fast-glob uses micromatch and Picomatch 2.3.2.
* RainbowKit / wagmi / WalletConnect / Reown includes unstorage / anymatch /
  Picomatch 2.3.2.
* API code generation also has glob-related development dependencies.

No direct Picomatch or Micromatch use was found in app-owned API or web source
by the targeted search. This does not establish that transitive code is
unreachable, that every affected copy ships in a production bundle, or that an
attacker controls a matching pattern. Trace the final bundle and caller inputs
before claiming exploitability or dismissing the advisory as development-only.

### Remediation handoff

1. Refresh advisory and registry data and identify compatible fixed releases.
   The scanner did not supply a confirmed fixed version; do not assume a
   particular release is safe.
2. Prefer compatible direct-parent updates for Vite, glob tooling and wallet
   dependencies. Inspect every resolved Picomatch copy in the lockfile.
3. Avoid blindly forcing a new major version across old consumers. Preserve
   wallet QR compatibility and connector schemas.
4. Run dependency audit, type checks, production builds, existing dependency
   compatibility tests and focused registration/publication/privacy checks.
5. Classify any remaining finding with reachability evidence and an explicit
   mitigation, not a blanket exclusion.

The queued dependency remediation task owns these upgrades. No package,
lockfile, payment gate or production setting was changed by this scan.

## Low priority: signup recovery storage

The privacy scanner flagged username flow to localStorage at:

`artifacts/monad-feet/src/pages/onboarding.tsx:142`

Rule: `USERNAME`; message: **Username sent to Local Storage**.

Source review confirms that interrupted signup stores a wallet-scoped recovery
record containing the invite code, username, name, bio and submitted transaction
hash. Successful registration removes the record. This supports recovery without
asking for another transaction, but an abandoned registration may leave that
record in the browser.

The report is a data-minimization warning, not proof of exfiltration or a legal
compliance violation. No actual stored user values or secrets were accessed.

Recommended review: minimize persisted profile fields, define an expiry and
clear option for abandoned recovery data, explain the purpose in the privacy
notice, and preserve the original hash recovery path. Do not remove recovery
state indiscriminately or introduce duplicate transaction prompts.

## Limits

Zero static findings is not proof of absence of security defects. This scan
did not independently audit contract economics, deployed authorization, wallet
settlement or production data. The separate HTTPS review and isolated privacy
tests are distinct evidence, not substitutes for the queued tracked scan.
