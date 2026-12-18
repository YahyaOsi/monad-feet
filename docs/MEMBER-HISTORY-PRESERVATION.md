# Member-history preservation before a contract change

## Status and execution boundary

Preparation only, November 18, 2026. The candidate described in
[PAYMENT-V2-ROLLOUT.md](PAYMENT-V2-ROLLOUT.md) is undeployed. There is no approved
replacement address, deployment package, migration policy or cutover.
**Migration execution is blocked.** No schema, proof, account, pending browser
state, access rule, chain record or app route was changed for this preparation.

The current registry remains
`0x616929D84ED483a26a568fC97A364e5c5eCBe39D` on chain 143.
Never rename an existing receipt's deployment to the candidate.

## Current implementation, not the archived assumptions

| Area | Current behavior | Required before a switch |
| --- | --- | --- |
| Registration | User has a legacy hash; `verified_registrations` has one receipt per user, without chain/contract | Add separate deployment-aware evidence; keep old rows and account ID |
| Posts and likes | Hash and verification timestamp, without chain/contract | Preserve historical proof; separate new publication/like evidence by deployment |
| Registration recovery | Key already includes chain, contract and wallet | Retain old keys; explicit old-deployment recovery UI |
| Post-publication recovery | Key already includes chain, contract and wallet | Retain old keys and drafts; prevent silent new-deployment resubmission |
| Subscription recovery | Key includes wallet and creator; saved quote includes chain/contract | New namespaced key plus a read-only legacy recovery adapter |
| Subscription quotes | Explicit chain and contract already exist | Preserve immutable quote identity; dispatch correct verifier |
| Payment ledger/subscriptions | Hash ledger and current entitlement lack direct deployment identity | Add provenance without replacing hashes or prematurely expiring access |

Current code uses `registrationChain.ts`, `socialChain.ts` and
`routes/subscriptions.ts`; the historical `chainProof.ts` reference is absent.
The existing `scripts/reconcile-registrations.cjs` supports a dry run and an
explicit development-only apply mode. It is **not** a replacement-contract
migration tool: do not run apply for this task or repurpose its registry
allowlist as proof that a receipt belongs to a new deployment.

## Aggregate inventory

Read-only development queries returned:

| Records | Total | With transaction hash | Evidence |
| --- | ---: | ---: | --- |
| Users | 5 | 1 | One matching verified-registration row |
| Verified registrations | 1 | 1 | Does not itself store deployment identity |
| Posts | 1 | 0 | Zero verified publication timestamps |
| Likes | 0 | 0 | None |
| Subscription quotes | 0 | 0 | None |
| Payment ledger | 0 | 0 | None |
| Subscriptions | 0 | 0 | None |

These are development counts, not a production migration estimate. No content,
wallet addresses or hashes were exported. Production inventory failed with
“Production database access requires an authenticated user.” Obtain
authenticated read-only access and repeat the inventory before making any
production readiness claim. Queries are in
`scripts/testing/migration-inventory.sql`. Counts alone never verify a receipt.

## Proposed preservation policy — requires owner approval

1. Keep user IDs, relationships, usernames and admission evidence unchanged.
   Do not consume another invite simply to establish new chain registration.
2. Keep every original receipt and deployment association immutable. Missing
   or ambiguous association is **unknown**, not “current registry.”
3. Retain valid legacy paid access until its verified expiry. Do not copy it
   into a claim of new-contract subscription. The exact dual-read access policy
   must be approved before implementation.
4. Keep legacy published history linked to its verified original deployment.
   Any new anchor is a separate, owner-signed event. Unsigned historical posts
   stay owner-only until valid publication; do not manufacture historical proof.
5. Require owner consent per re-registration or re-anchoring transaction with
   destination, content commitment and gas disclosure. No background signing,
   batch spending or automatic retry of an uncertain send.
6. Do not claim media, messages, comments, invitations, points or followers
   migrated on chain. They remain backend records unless separately authorized.

## Additive data design for later implementation

Use an explicit deployment catalog keyed by chain ID and contract address,
with independently verified runtime pin, activation state and receipt adapter
version. Deployment status and admission/access policy are distinct.

Create additive evidence records for registration, publication, likes and
payments containing: entity/account ID, deployment, transaction hash, log index
where applicable, event type, block number/hash, verified time and verifier
version. Unique chain/transaction/log identity prevents replay; link evidence
to its original owner and object. A user can have registration evidence on
multiple deployments without replacing their account or legacy proof.

Store new subscription provenance separately from current entitlement. Preserve
the permanent replay ledger; renewals cannot free an old hash for reuse.
Existing quotes provide useful association, but backfill only after canonical
receipt verification. A hash or verification timestamp alone cannot establish
which registry emitted an event.

Do not implement this schema until policy approval. Use the project's normal
development-schema and approved Publish process, not startup DDL or custom
production migration scripts. Data reconciliation is a separately authorized
application operation, never a destructive reset.

## Resumable reconciliation design

1. Approve a run manifest: source/target deployments and runtime pins, policy
   version, verifier version, finalized chain snapshot, scope and dry-run mode.
   Lock the run identity to these values. Reject a resume with changed inputs.
2. Enumerate records in stable primary-key order with a high-water mark per
   table. Capture a per-record input fingerprint; never log private captions,
   tokens or media links. Protect detailed manifests as private operational data.
3. Classify each independently: `verified_legacy`, `unknown_origin`,
   `missing_hash`, `pending_receipt`, `reverted`, `ownership_mismatch`,
   `replay_conflict`, `rpc_unavailable`, `owner_action_required`, or
   `already_recorded`. Unknown and unavailable are not verified or deleted.
4. Verify canonical chain, successful receipt, exact emitter/call/owner/content
   commitment and finalized block using the proper historical adapter. Never
   use the replacement address as a default for historical rows.
5. Dry run produces counts, blockers and proposed evidence associations only.
   Owner reviews policy and the production inventory before any write mode.
6. A later authorized worker acquires a bounded run lease; each evidence write
   is an idempotent transaction with its item checkpoint. Compare the source
   fingerprint again before committing. Conflict means requeue/review.
   Crash before commit retries safely; crash afterward sees `already_recorded`.
7. RPC timeouts back off and retain the item. Pending transactions remain
   recoverable on the original deployment. No fresh wallet send is part of
   reconciliation.
8. Resume only with the approved run manifest. Process unresolved items and a
   delta pass for records changed or created since the snapshot, not just
   increasing IDs. Reconcile counts and invariant violations before cutover.

## Browser and API changes after approval

Keep old local-storage keys intact. Offer “Recover previous contract action”
separately from “Create a new action”; show the deployment and wallet. A legacy
subscription's saved quote determines its adapter even after a new key format
is introduced. Missing deployment information requires review, not relabeling.

Wallet/onboarding must distinguish app membership, legacy verified registration
and registration on the target contract. Feed history keeps original proof
links. Re-anchoring requires a fresh owner signature and must not create a
duplicate app post, spend again on resume, or disclose paid content.

## Verification and rollback gates

Before execution, test with isolated synthetic records: multiple deployments
for one member, unknown hashes, same transaction offered twice, mismatched
wallet/content, active legacy access, expired access, old browser intents,
crash before/after commit, changed source during a batch and RPC outages.
Confirm that every dry run leaves record counts, proof hashes and permissions
unchanged. Run critical signed-in UI testing only once the new flows exist.
These migration tests have **not** run; no migration implementation exists.

The preparation verified schema/key behavior and read-only development totals.
Existing receipt/recovery tests remain useful but are not migration evidence.

Rollback stops new target sends and reconciliation while retaining accepted
receipts, run checkpoints and valid purchased access. Restore routing/config
only through an approved release. Never roll back the database over newer
payments, delete historical proofs or pretend chain transactions were reversed.
