# Private cross-device post recovery

## Delivered behavior

Feed and Private Feed show an owner-only, paginated list of unfinished server
drafts. Signing in with the same wallet on another browser does not require the
original browser's local storage. Local recovery is retained, including an
original hash that has not yet reached the server.

After wallet simulation and before opening the wallet, the server checks the
existing chain anchor and atomically records a versioned submission intent.
Concurrent browsers cannot acquire that
intent twice. Submitted hashes are retained on the server when reachable;
otherwise the intent remains uncertain, never silently reset. Confirmed
anchors use the existing receipt verifier and finalize without a new signature.
Successful finalization removes the draft from recovery lists, not from storage.

Prepared, uncertain, submitted, reverted and confirmed outcomes are distinct.
A verified reverted receipt releases only the matching attempt for an explicit
retry, even if another browser is still checking the same receipt. If the hash
was not saved to the server, the browser can supply it for independent receipt
and calldata verification. An RPC failure or missing receipt does not prove a
revert. Original transaction hashes can still be supplied manually.

Earlier drafts default to unknown rather than pretending no transaction was
sent. Without a recoverable anchor or original hash, they are preserved and
cannot automatically request another transaction. A lost wallet rejection
response can also leave an uncertain intent; safety takes priority over
automatically unlocking it. Closing a local draft does not delete server history.

## Boundaries

This uses the existing Monad registry. No contract address, ownership proof,
legacy post, production data or account was migrated. Draft captions are never
returned to another member, public feed, notification or broadcast.

The additive schema introduces submission state, attempt version and a submitted hash. Existing
rows receive unknown state, not fabricated evidence. Development schema was
applied without truncation; production schema must go through the normal
approved publish flow. Do not run a destructive reset to enable this feature.
For rollback, revert application changes while retaining the additive columns
and all drafts/receipts.

## Verification

The unit suite covers original receipt recovery, wrong author/commitment,
outages, unknown/pending submission, cleared browser storage and no duplicate
wallet requests. Disposable PostgreSQL tests cover signed sessions, ownership,
server hash persistence, independent receipt-based revert status, finished-post
filtering and four concurrent intent requests yielding only one acquisition.

Browser fixtures verify the UI separately; synthetic hashes and intercepted
wallet/API responses are not evidence of a live transaction. No live publishing,
payment, transfer or production deployment is authorized by these tests.

## Remaining limits

Recovery uses bounded chain log windows and offers manual hashes for older
receipts outside those windows. Automatically tracking sped-up/cancelled
transactions across devices is separate work; uncertain outcomes stay blocked
instead of requesting a second transaction.
