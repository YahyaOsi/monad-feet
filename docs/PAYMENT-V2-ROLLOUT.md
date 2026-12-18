# Approval-gated creator-price enforcement

## Reconciled status

The historical name “V2” is ambiguous. `MonadFeetV2.sol` is the supplied source
for the **currently deployed** registry. It does not enforce creator prices.
The live app's paid gates are enabled, not closed. Its server-issued quotes
and verified payment ledger remain authoritative for private access.

The new preparation is `contracts/MonadFeetPriceEnforced.sol`, a separate,
**undeployed, unaudited candidate**, not a replacement for that evidence file.
No address, ABI, payment gate, account, history or production data was changed.
There is no approved replacement deployment or owner-signed transaction.

## Candidate behavior and evidence

* Registered creators set their own `creatorPrice` in wei using
  `setCreatorPrice(uint256)`. It emits `CreatorPriceUpdated`.
* Zero pauses future sales without revoking access already purchased.
* `subscribe(address,uint256 expectedPrice)` requires the expected price to
  match the current creator price and the exact attached value. A price change
  before mining reverts rather than charging a different price.
* The old single-argument selector is absent.
* Creator receives floor(value × 8800 / 10000); treasury gets the remainder.
* Subscription and game transfers share a reentrancy guard. Subscription
  state is updated before external transfers; either transfer failing rolls
  the entire transaction back.
* Expiry retains current behavior: mining timestamp plus 30 days, not additive
  renewal. The app must continue to explain and restrict premature renewals.
* Registration, social publication, game amounts and hybrid admission behavior
  are otherwise retained. No automatic state migration is implemented.

Reproduce:

```sh
node scripts/testing/prepare-price-contract.mjs --simulate
```

Solidity 0.8.38, optimizer enabled at 200 runs, Osaka. The compiler tooling
was updated to remove vulnerable temporary-file dependencies; this regenerates
candidate bytecode and does not approve or change any deployed contract.
Compiler input, ABI,
creation bytecode, runtime template and immutable references are generated in
`generated-artifacts/price-enforcement/` (excluded from Git and publishing).
The command prints the creation-bytecode hash. Rebuild and record it for the
exact reviewed source; any change invalidates prior approval.

Read-only EVM calls compile and instantiate the candidate only inside discarded
simulation state. Tests exercise creator-only registered price setting, under/
overpayment, price changes before mining, split, expiry, paused sales, retained
access, cross-function callbacks, recipient rejection and old-selector rejection.
Treasury fixtures are synthetic accepting/reverting receivers. These tests are
not a local-node integration run, independent audit, real payment, browser
checkout test or proof of production readiness.

Current legacy receipt, replay, concurrency and recovery evidence is in
[SUBSCRIPTION-VERIFICATION.md](SUBSCRIPTION-VERIFICATION.md). It does not establish
that a future candidate integration works.

## Required approvals and sequence

1. **Review candidate and migration design first.** Independently review the
   whole contract, treasury delegation risk and callback behavior, not only
   price checks. Complete the separately planned preservation of member and
   payment history. A fresh deployment starts empty.
2. **Approve an exact deployment package.** Record source and creation-bytecode
   hashes, compiler input/settings, chain 143, the immutable fee recipient
   `0x23B4C6DdcA73ba99045E1c0Def939BD41932E773`, approved deploying wallet and a
   maximum gas budget. The owner signs in their wallet. Never request keys.
   Nothing in this document authorizes deployment or expenditure.
3. **Verify, without cutover.** Independently retrieve the deployment receipt,
   successful creation transaction, address, code and fee recipient. Compare
   compiled runtime including every immutable reference and metadata; record
   the full runtime hash. Source verification and simulation are not an audit.
4. **Build isolated integration against the verified deployment.** No blind
   replacement of global addresses. Version quotes/receipts by chain, contract
   and ABI. Keep the legacy verifier available for pending legacy receipts and
   preserve existing paid access until its verified expiry.
5. **Price UI and API.** Read price from chain; the database becomes a confirmed
   display cache, never the authority. Setting price requires a wallet-signed
   setter receipt with matching wallet, event, contract and value. Do not
   optimistically report success. Refresh on-chain price before quoting and
   sending. Update OpenAPI, generated clients and all checkout callers together.
6. **Price races and recovery.** Send the quote's expected price, not a newly
   fetched replacement amount without consent. A definitively reverted receipt
   may offer a fresh quote with explicit consent. Pending/unknown submissions
   must never trigger a second send. A successful payment remains valid after
   the creator changes price: compare its call/event to the original quote and
   mining time, not the current price. Preserve atomic claim/grant and permanent
   replay protection across both deployments, DB failure and reload retries.
7. **Verify integrated behavior before approval to switch.** Local EVM/isolated
   DB tests must cover price setters, both price-race outcomes, replay,
   concurrent claims, reverted recipient transfers and recovery. One critical
   browser pass must cover signed price change and checkout/reload. These new
   integration tests have not run because no candidate UI/API is wired.
8. **Approve a specific live payment separately.** Owner chooses test wallets,
   creator, price and maximum spend. Verify actual settlement and creator/
   treasury balances (accounting for gas), exact 88/12 rounding, receipt and
   authoritative content access. No simulated result substitutes for this.
9. **Approve cutover and publishing separately.** Record deployment identity,
   migration report, successful test evidence and rollback criteria. Do not
   enable a candidate merely because it compiled, passed simulations or a task
   was restored. Existing live gates remain unchanged throughout preparation.

## Rollback and disclosures

The separate [member-history preservation plan](MEMBER-HISTORY-PRESERVATION.md)
records current proof/key gaps, the development inventory, blocked production
inventory, proposed policy and resumable reconciliation design. Execution
remains unapproved.

Before any switch, retain the old release/configuration and additive receipt
adapters. Stop *new candidate sends* on mismatched runtime/treasury, unavailable
price reads, unexplained settlement or failed recovery; keep read-only access
and reconciliation for already verified purchases. Rolling back the interface
does not reverse chain transactions or erase legitimate candidate payments.
Never restore a database snapshot over newer payment evidence or delete ledgers.

The application remains hybrid: files, messages, invitations, moderation and
other state depend on the backend. This candidate neither migrates historical
proof nor makes the entire product on chain.
