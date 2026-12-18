# NFT admission verification

## Approved scope

The owner confirmed on November 18, 2026: keep current invite rules; MoFeet
collection details are not announced yet. No starter invite is granted to
CHOG or invite-code entrants. Existing earned invites remain unchanged.
The archived request for exactly one starter invite is superseded.

CHOG Genesis remains enabled at
`0xc96d31f8626c6d03fae5dcd3d61e3fb9f4a73763` on Monad Mainnet (143).
MoFeet NFT is a separate collection and admission remains unavailable.
Neither October 10 nor the mint checklist enables ownership or admission.
No address was substituted, entitlement changed or contract deployed.

## Current protections and regression evidence

* A signed session controls the wallet identity. Request bodies cannot select
  another wallet; required registration evidence is still checked.
* CHOG reads check chain ID, deployed code, ERC721 interface support and
  `balanceOf` at the configured collection, not at the platform registry.
* Preflight and final registration both request fresh ownership checks.
  A positive preflight does not admit a wallet that no longer holds a token.
* Ordinary member reads cache ownership for up to 30 seconds; CHOG-only member
  access is therefore bounded-stale rather than instantly revoked on transfer.
* Supplying a valid invite creates independent invite admission, even for a
  CHOG holder. A later NFT transfer must not revoke that admission.
* NFT RPC failure denies NFT-only entry, while a valid invite remains usable.
* Registration retries preserve the existing account and do not issue extra
  rewards or starter invites.

Focused mocked-RPC and route tests passed for holder/nonholder outcomes,
invalid wallet, wrong chain, missing collection code, unsupported interface,
cached versus fresh ownership, loss of ownership after preflight, independent
invite entry, outage handling and idempotent registration.

```sh
pnpm --filter @workspace/scripts exec tsx --test \
  ../artifacts/api-server/src/lib/chog.test.mjs \
  ../artifacts/api-server/src/lib/registrationRoutes.test.mjs
```

The route tests use an in-memory database adapter. They do not prove real
wallet signing, live ownership or production signup. No live NFT transfer,
registration transaction, point boost or mint was performed.

## MoFeet activation prerequisites

Wait for the owner to announce and approve the public collection address,
chain, token standard, purchase link and eligibility restrictions. Then
verify the actual collection independently, add a separate server-side
ownership adapter tied to signed sessions, recheck ownership at signup, and
test holders/nonholders, outages and replay. Do not treat the CHOG address or
the platform registry as the MoFeet collection. Public access copy must stay
unavailable until that separate path is configured and verified.
