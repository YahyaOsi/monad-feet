# Creator payment verification

## Current result

On November 18, 2026, read-only Monad calls confirmed chain 143, the pinned
registry runtime hash and the configured treasury. Existing payment gates were
already enabled and were not toggled. No paid transaction, contract change,
production write or deployment was performed.

`node scripts/testing/verify-subscription-deployment.mjs` checks:

* Live runtime hash and fee recipient.
* A simulated 100 wei subscription pays 88 wei to the creator and 12 to the
  treasury. Synthetic recipient contracts reject any other amounts.
* A simulated one wei subscription succeeds, paying zero to the creator and
  one to the treasury due to integer rounding.
* A separate simulation succeeds with the treasury's actual current code.

These are `eth_call` simulations with a synthetic funded caller and creator
registration state override. They do not persist registration or move funds.
They verify the current runtime against its existing pin, not repeat the
historical compiler/source equivalence analysis or provide an independent audit.

## Receipt and access enforcement

The API already verifies the runtime, treasury, transaction identity, chain,
sender, registry destination, canonical subscribe calldata, exact quote amount,
matching event and 30-day expiry. A server-issued quote binds the creator and
subscriber. The transaction must be mined within the quote window. Recovery
after quote expiry is accepted if the original mining time was valid and
subscription access has not expired.

Added adversarial regression checks cover forged event participants, emitter,
amount and expiry, underpayment, and delayed recovery. They run in the standard
unit suite so future changes cannot silently omit payment validation tests.

The database claim runs atomically with the subscription grant, locks the
subscriber and quote, and records every payment hash in a permanent ledger.
An empty disposable development database verified concurrent duplicate claims,
replay across quotes, rollback on grant failure, replay after renewal, and
access rejection without matching ledger evidence or after expiry.

Client recovery tests verified API/RPC failures preserve the transaction hash,
reload recovery does not send again, uncertain submissions require recovery
rather than another payment, and unavailable storage fails before sending.
These are code-level tests, not a real wallet payment or a signed-in browser
test.

## Reproduce safely

```sh
node scripts/testing/verify-subscription-deployment.mjs
pnpm run test:unit
RUN_DATABASE_TESTS=1 node scripts/testing/run-isolated-db-test.mjs artifacts/api-server/src/lib/subscriptionClaims.integration.test.mjs artifacts/api-server/src/lib/subscriptionPayment.test.mjs
```

The isolated runner requires a development PostgreSQL role allowed to create
its own temporary database. It applies the schema to that empty database and
removes it afterward. Never supply production credentials.

All 176 unit tests passed. The seven focused receipt/claim test groups passed;
the expanded renewal/access database assertions also passed.

## Paid message requests

The Messages gate and creator profile already share `useSubscriptionPayment`.
Messages reloads its server-authorized thread only after checkout succeeds;
it does not grant access from a wallet hash or unchecked API response.

Recovery now distinguishes a **confirmed reverted** transaction from pending,
mismatched or unavailable verification. A matching reverted receipt clears the
saved attempt so a new, explicitly consented payment can be offered. Other
failures preserve the hash and cannot silently send a second payment. Reverted
transactions can still incur network gas.

Focused recovery and receipt tests passed, including an intercepted RPC test
that only classifies a matching wallet/registry/hash reverted receipt as safe
to retry. Frontend and backend type checks passed. These are synthetic tests,
not live paid-message settlement evidence.

A desktop synthetic browser pass exercised declined consent, pending/503,
non-revert rejection, reload recovery without another send, server/client
confirmed reverts, unknown submission recovery and successful thread unlock.
Wallet sends and API responses were intercepted; real wallet settlement was
not tested. A successful verification followed by a thread outage shows a
read-only Retry error, with no composer or new Subscribe action. The tester
flagged disappearance of the payment gate, but screenshot/code review confirmed
this is fail-closed and avoids asking an already-paid user to pay again.
The fixture did not preserve the Messages deep-link during session restoration;
real-wallet deep-link behavior remains unverified.

## Boundaries that remain

* Creator listing prices are **not enforced by the deployed contract**.
  Server quote enforcement must remain authoritative for private content.
  A contract-level subscription alone must not grant app access.
* Creator share uses integer division; the treasury receives the remainder.
* Onchain renewals replace expiry rather than extending it.
* Treasury delegated-code behavior can change; receipt and deployment checks
  must continue to fail closed on mismatches.
* Smart-wallet relay payment support is not claimed by the direct-call
  verifier. No new wallet payment path was enabled.
* Existing registration and historical post migration need their separately
  planned reconciliation. Do not fabricate receipt evidence or relabel chain
  state to fill those gaps.
* Media, messages, invitations and much other state remain off chain. These
  checks do not establish complete decentralization or overall launch safety.
