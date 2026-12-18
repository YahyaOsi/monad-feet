# Wallet browser performance

## Scope

Improve existing MetaMask, Rabby and OKX wallet connections without removing
other wallet choices, weakening sign-in, or submitting transactions.

The live runtime investigation found intermittent Monad RPC rate limits and
slow streak-recovery requests. It did not establish a wallet-specific backend
failure. These client improvements do not claim to resolve upstream RPC quotas
or all image-loading latency.

## Changes

- When MetaMask's own injected provider is detected, use it directly while
  retaining MetaMask branding and the `io.metamask` connector ID.
- Show MetaMask, Rabby Wallet, OKX Wallet and WalletConnect as the only main
  picker choices. Other wallets use WalletConnect's separate All Wallets
  explorer, rather than separate main cards.
- In all browsers, leave unused remote wallet SDKs cold.
  Initialize them on an explicit connection or when restoring a saved remote
  connection. Keep both the most recently used connector and persisted
  secondary connections eligible for restoration.
- Preserve ordinary SDK connection and session behavior after activation.
- Batch concurrent public Monad reads, using a 16 ms collection window and at
  most 20 requests per batch. A read-only public RPC probe accepted that size.
- Give recurring public contract reads short stale times. Do not fetch like
  state for missing, unsigned, or locked posts. The actual like action still
  forces a fresh chain read before deciding whether a transaction is needed.

## Connection reliability

- Prefer curated EIP-6963 announcements, wallet namespaces and provider lists
  over assuming `window.ethereum` belongs to the selected card. This includes
  OKX announced without a global `okxwallet` namespace and MetaMask installed
  alongside a different default extension.
- Native connections retain canonical connector IDs. They use one
  `eth_requestAccounts` approval instead of a permissions prompt followed by an
  accounts prompt. Explicit disconnects retain their persistent shim.
- Native provider lookup is repeated when used rather than closing over the
  original default provider. A wallet first installed/injected after the picker
  was configured may still need the provided reload control.
- Read-only native wallet calls have a 10-second deadline. Native connection
  approvals have a two-minute page wait limit, but timing out does not cancel a
  pending request in the wallet. Retrying cannot silently issue a duplicate
  approval while that wallet request remains unsettled.
- Remote SDK setup and provider lookup have 15-second wait limits.
  Authorization probes have a 12-second limit and failure means unauthorized,
  rather than throwing out of Wagmi's startup reconnect loop. Saved-session
  reconnection has a 15-second limit; explicit remote pairing retains the SDK's
  normal approval flow.
- Remote restore checks accept both the underlying connector identity and
  RainbowKit's persisted picker alias. They do not rename remote sessions.
- Session, challenge, verification, logout and profile HTTP requests have
  separate 15-second network deadlines and preserve account-switch aborts.
  Wallet signatures and payments are not timed out or retried by these helpers.
- Restricted local storage cannot abort the sign-in state effect. Server-side
  wallet verification remains mandatory and independent of cached addresses.
- After 12 seconds the app entrance offers wallet-unlock/pending-request
  guidance, a reload action and a sign-in-link copy action. Reloading does not
  submit a transaction or sign a message.
- Failed explicit connections show sanitized, actionable feedback. If an
  immediate rejection leaves RainbowKit's opening view stale, only its
  disconnected picker subtree is reset. Wagmi and the authenticated session
  provider stay mounted; no storage is cleared and no request is replayed.

### Reliability verification

- The 250-test fixture-only suite passed before the final feedback refinement.
  All 23 targeted wallet checks passed after it, including the added feedback
  regression. Final frontend typecheck, production build and public prerender
  passed.
- An isolated mobile browser pass verified selected MetaMask behind a different
  default provider, OKX through EIP-6963 without a global namespace, single
  account approvals, unsigned gating, explicit mocked sign-in, reload restore,
  bounded chain-read failure/retry and session-HTTP failure/retry.
- That pass found an immediate-rejection picker race; the feedback refinement
  addresses it without changing the connection or signature approval policy.
- A targeted follow-up confirmed immediate rejection closes the stale picker,
  displays the cancellation alert and leaves Connect wallet enabled. The next
  explicit attempt succeeds without reload or Back, with two total approval
  attempts, no permissions prompt and no automatic duplicates. Explicit mocked
  sign-in still reaches onboarding afterward.
- WalletConnect reached its local QR panel without an undefined-provider crash.
  Live relay pairing and the external catalog remain unverified. One isolated
  QR context reported denied sessionStorage access; it was not established
  whether this came from the external frame or the test harness.
- These are synthetic browser providers and mocked auth endpoints, not
  physical MetaMask/OKX device tests or evidence of faster wall-clock approvals.

## Reproducible local measurement

From the repository root:

```sh
NODE_ENV=production PORT=5000 BASE_PATH=/ pnpm --filter @workspace/monad-feet run build
node scripts/testing/wallet-performance.mjs sample metamask
node scripts/testing/wallet-performance.mjs sample rabby
```

This uses a temporary local static server, empty injected-provider fixtures,
a 390 by 844 viewport, fourfold CPU slowdown and gzip-compressed assets.
It does not sign, connect to a real account, or simulate real network latency.
The server closes after the probe. Reports go into ignored generated output.

| Probe | Startup script bytes | Compressed script bytes | Script requests |
| --- | ---: | ---: | ---: |
| Earlier local production build, MetaMask-style fixture | 2,925,818 | 898,799 | 12 |
| Updated build, MetaMask-style fixture | 1,167,237 | 361,035 | 8 |
| Updated build, Rabby-style fixture | 1,167,237 | 361,035 | 8 |

The updated injected contexts did not download the MetaMask SDK, the
WalletConnect core, or the Base SDK during this disconnected startup probe.
The remaining wallet icon modules are intentionally still available.

The earlier build's MetaMask-style readiness measurement was 11.6 seconds.
Updated MetaMask-style samples varied between 9.7 and 15.1 seconds on the shared
runner; a Rabby-style sample was 8.0 seconds. These single samples are noisy and
do **not** establish a reliable wall-clock speed improvement. The repeatable
result is substantially less startup JavaScript, not a claimed mobile speed
percentage or physical-device benchmark.

## Verification

- Production build and public-page prerendering passed.
- Frontend type checking passed.
- Wallet-startup unit checks cover cold unused SDKs, explicit connection,
  recent and secondary session restoration, shared SDK initialization,
  native MetaMask provider identity, other connector types and HTTP batching.
- Existing wallet-fixture safety, query-key isolation, QR generation and wallet
  dependency compatibility checks passed.
- Mobile browser connector checks passed with isolated MetaMask-like and
  Rabby-like EIP-6963 providers: both connected without a QR prompt, reached
  the feed route and restored their sessions after reload. The wallet picker
  retained the other wallet choices.
- A separate unsigned MetaMask-like context stayed on the sign-in page until
  the explicit signature action. It then called the mocked challenge/verify
  endpoints and restored its session after reload. No real signature was used.
- The browser fixture did not cover account switching, unsigned Rabby signing
  or live WalletConnect QR pairing. The fixture had unimplemented feed API
  responses, so this was connection/restore coverage, not a feed-content test.
- The curated picker was checked in an ordinary mobile browser and with
  MetaMask-, Rabby- and OKX-like providers. All three injected choices connected
  and restored. A pre-existing saved `io.rabby` connection also restored.
- WalletConnect's QR screen and its Open control reached the All Wallets modal.
  The external explorer's wallet tiles were blocked by test isolation, so a
  complete live catalog load or pairing is not claimed.
- Real MetaMask and Rabby app/device testing is separate from injected-provider
  browser fixtures. Do not describe these fixtures as physical-device proof.
- Publishing and mainnet wallet transactions are not performed by these checks.
