# Clean checkout verification

## Result

Verified November 18, 2026 in Linux with Node 24 and pnpm 10.26.1.
Two different source states were tested, and must not be confused:

1. GitHub's API confirmed `YahyaOsi/monad-feet` is public with default branch
   `main`. Its clean shallow clone was older than the workspace. A frozen
   install using a new package store was rejected by the registry firewall
   for `proxy-addr@2.0.7`. No bypass, remote write, visibility change or history
   rewrite was attempted.
2. Current application source was independently exported into an ignored
   `.local` directory without existing `node_modules`, build products, personal
   agent state or environment credentials. The local proxy changes were
   included. A separate frozen install and new package store succeeded.

The public repository still requires a reviewed source synchronization before
these newer setup results can be claimed for its main branch.

## Current source checks

Passed:

* Frozen lockfile installation from a new package store.
* Drizzle schema push into a newly created empty development database.
* Full workspace type checking.
* API build and frontend build with public-page prerendering.
* Signed out app entry and public feed startup.
* Same-origin HTTP health and feed calls through the local Vite proxy.
* Private Mint Checklist returning 401 to guests.
* No member records created during signed out startup.
* Same-origin `/api/ws` connection returning a presence message for a synthetic
  verified member/session. This tested transport routing, not a real wallet
  signature or production account.
* Cleanup of the disposable database and both service process groups.

The harness passes a minimal child environment, omitting Replit router/plugin
identifiers and storage secrets. Database access uses the development PostgreSQL
server, but its temporary database starts empty; it does not clone user data.
This is not a test on macOS, Windows, or an unrelated cloud PostgreSQL provider.
Optional native module install scripts were skipped by pnpm; the tested flows
worked without enabling them.

## Local routing

Start the API on port 8080, then use:

```sh
PORT=5173 BASE_PATH=/ LOCAL_API_ORIGIN=http://127.0.0.1:8080 pnpm --filter @workspace/monad-feet run dev
```

Open `http://localhost:5173`. HTTP, WebSockets and server-rendered public shares
use the chosen local API. The origin must be a loopback HTTP origin with no
credentials, path or query. The proxy preserves the browser Host header.
Leave the option unset for managed Replit routing. This Vite proxy is for local
development, not a production server; use the documented reverse proxy when
deploying both services outside managed routing.

## Repeating the isolated checks

First prepare a separate source directory under `.local`, install its
dependencies with a new package store, and supply only a development database
connection to the parent harness. The database role must be allowed to create
and remove its own disposable database. Do not use production.

```sh
RUN_DATABASE_TESTS=1 node scripts/testing/verify-clean-checkout.mjs .local/current-checkout
```

The harness uses ports 28880 and 28881 and saves logs inside the isolated
directory. It does not install dependencies, clone a remote, copy credentials
to disk, run paid actions, or change the app's configured database. Its database
name is random and its cleanup only removes that database.

## Storage and remaining boundaries

Replit-managed object storage requires its credential sidecar. Setting directory
variables alone is insufficient on a plain machine. Startup without uploads
worked, but no external storage provider, upload, or private media download was
tested. Supplying a provider adapter is separate work, not a fallback hidden
inside this setup.

Real wallet signing, payments, chain writes, production account continuity,
browser interactions and a public-repository install after synchronization
remain outside this test evidence. The unresolved Picomatch advisory documented
in [dependency security](DEPENDENCY-SECURITY.md) remains; a successful install
is not a clean security audit.
