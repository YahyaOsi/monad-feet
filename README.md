# MoFeet

**MoFeet is where creators share what doesn’t go on the timeline.**

[![License: MIT](https://img.shields.io/badge/License-MIT-purple.svg)](LICENSE)

MoFeet gives crypto creators a place to share public previews and subscriber-only
posts and photos. Monad Mainnet powers network transactions and MON payments. This
repository contains the React frontend, Express API, shared database and API
packages, and Solidity contract source.

Built by MoFeet's solo founder/developer. Original project code is available
under the [MIT License](LICENSE). See [third-party attribution](THIRD_PARTY_NOTICES.md)
for libraries, adapted components, fonts, and licensing qualifications.

**Start here:** [Live app](https://mofeet.app) ·
[Three-minute walkthrough](docs/DEMO.md) · [Setup](#install) ·
[Architecture](docs/ARCHITECTURE.md) · [Reviewer guide](docs/BUILD-WINDOW.md) ·
[Verification](docs/VERIFICATION.md) · [CI setup](docs/CI.md) ·
[License](LICENSE) · [Attribution](THIRD_PARTY_NOTICES.md)

![MoFeet public landing page in the development preview](docs/images/landing.jpg)

*Current signed-out development-preview screenshot. This is not a historical
hackathon snapshot or evidence of authenticated/payment behavior.*

## Why MoFeet

Creators and communities need more than a feed: they need a way to publish,
support each other, and return to a shared space. MoFeet combines those
flows in a wallet-based product, rather than treating subscriptions, identity,
and community activity as unrelated tools.

Monad provides the EVM-compatible transaction layer for supported actions.
The app combines wallet interaction and transaction evidence with a conventional
database and protected media storage, keeping the chain/data boundary explicit.

For reviewers, the most useful path is to follow the
[short demo](docs/DEMO.md), inspect the [architecture](docs/ARCHITECTURE.md),
and compare the [in-window source snapshots](docs/BUILD-WINDOW.md).
The current repository includes later improvements; those are labeled rather
than presented as pre-deadline work.

## Product overview

- Wallet-based profiles and membership through eligible NFT ownership or an invite.
- Social feeds, photo posts, comments, search, and discovery.
- Creator subscriptions and subscriber-only content.
- Direct messages, notifications, and live presence.
- Daily activities, streaks, in-app points, and leaderboards.
- Monad transaction integration for supported actions and publication evidence.

Creator subscriptions and payments are live according to the founder's
confirmation; this is not an independent security audit. Post text and media
are stored off chain: on-chain publication evidence does not mean the entire
app or its content is on chain. App points are not tokens or cash.

The planned MoFeet NFT collection and token are not released features.
Do not infer eligibility, token allocation, or monetary value from points.

## Architecture

| Layer | Technology |
| --- | --- |
| Web app | React 19, TypeScript, Vite, Wouter |
| Interface | Tailwind CSS, Radix UI / adapted shadcn components, Framer Motion |
| Server state | TanStack Query |
| Wallet integration | RainbowKit, wagmi, viem; Monad mainnet, chain ID 143 |
| Backend | Node.js, Express 5, REST API, WebSockets |
| Persistence | PostgreSQL, Drizzle ORM |
| API contracts | OpenAPI, Orval-generated clients, Zod |
| Uploads | Object storage integration with protected media routes |
| Workspace | pnpm monorepo with shared TypeScript packages |

The browser and API share an origin. Wallet authentication and content
authorization are enforced by the API, not just hidden interface controls.

## Repository contents

- `artifacts/monad-feet/`: React and Vite web app
- `artifacts/api-server/`: Express API
- `contracts/`: Solidity contract source
- `lib/`: shared database, API clients, schemas, and storage libraries
- `scripts/`: workspace utilities
- `docs/`: chain verification notes and launch limitations

## Install

The public GitHub checkout was checked on November 18, 2026. Its older lockfile
was blocked by the package firewall for `proxy-addr@2.0.7`. The newer workspace
source passed a separate fresh installation; it has not been synchronized to
that public branch by this verification. Do not bypass the firewall. See the
[clean checkout report](docs/CLEAN-CHECKOUT.md) for evidence and limitations.

Use Node.js 24, pnpm 10, and a PostgreSQL database that you own and can safely
use for development. From a fresh checkout:

```sh
git clone https://github.com/YahyaOsi/monad-feet.git
cd monad-feet
pnpm install --frozen-lockfile
```

## Environment

Create a local `.env` file from `.env.example`. Never commit `.env` or paste its values into GitHub.

The API requires `DATABASE_URL` and a strong `SESSION_SECRET`. Object uploads also need compatible object-storage credentials and configuration. The current upload implementation uses Replit-managed object storage, so configure a supported storage provider before running uploads outside Replit. Do not add credentials to this repository.

Never use the production database for initial setup. This repository intentionally
does not include credentials, member records, or uploaded private media.

## Database and local development

Copy the environment template and edit the copy with your own development values:

```sh
cp .env.example .env
```

The commands below assume a POSIX-compatible shell and a shell-compatible `.env`
file. The development scripts do not automatically load the root `.env`.

```sh
# Load your local configuration in each terminal that needs it.
set -a
. ./.env
set +a

# Review the schema before applying it to your development database.
pnpm --filter @workspace/db run push

# Terminal 1: API
PORT=8080 pnpm --filter @workspace/api-server run dev
```

In another terminal, load `.env` in the same way and start the frontend:

```sh
PORT=5173 BASE_PATH=/ LOCAL_API_ORIGIN=http://127.0.0.1:8080 pnpm --filter @workspace/monad-feet run dev
```

Both `PORT` and `BASE_PATH` are required by the Vite configuration. Verify API
liveness at `http://localhost:8080/api/healthz`.

Open `http://localhost:5173`. `LOCAL_API_ORIGIN` opts into Vite's local HTTP and
WebSocket proxy; it accepts only a loopback HTTP origin and preserves the browser
Host header for wallet origin verification. Public share rendering uses that
same API. Leave it unset in Replit's managed routing.

Alternatively, omit `LOCAL_API_ORIGIN` and place a reverse proxy in front of both
services. The browser uses same-origin `/api` and `/api/ws` paths. For example,
if you have [Caddy](https://caddyserver.com/) installed, save the following as a
local `Caddyfile`, run `caddy run`, and open `http://localhost:3000`:

```caddyfile
http://localhost:3000 {
    handle /api {
        reverse_proxy localhost:8080
    }
    handle /api/* {
        reverse_proxy localhost:8080
    }
    handle {
        reverse_proxy localhost:5173
    }
}
```

Do not bypass same-origin routing by introducing broad CORS or insecure cookie
settings. Replit-managed object uploads require its storage credential sidecar;
they will not work on a plain local machine solely by filling in directory
variables. To use uploads elsewhere, adapt the storage client and configure
your provider's authentication. Wallet signing also requires a supported wallet
and connectivity to Monad mainnet; use caution with real funds.

## Checks and builds

```sh
pnpm run typecheck
pnpm run test:unit
pnpm run check:docs
pnpm --filter @workspace/api-server run build
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/monad-feet run build
```

The [ready-to-install GitHub workflow](docs/CI.md) runs type checks, fixture tests,
documentation checks, and builds once activated. Automatic CI is not currently
claimed as enabled: the connected GitHub integration rejected writing the
workflow file. The same commands have been verified in the development workspace.
For scope and excluded real-world checks, see [verification](docs/VERIFICATION.md).

Regenerate API clients with `pnpm --filter @workspace/api-spec run codegen`
only after intentionally changing `lib/api-spec/openapi.yaml`.
Database-backed test commands require an isolated test database, not production.
See [`scripts/testing/README.md`](scripts/testing/README.md).

## Managed workspace development

The registered app and API services provide their own routing and port settings.
Their development commands are:

```sh
pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/monad-feet run dev
```

## Build history

For official event references, dated source snapshots, and the distinction
between build-window work and later maintenance, read the
[reviewer and build-window guide](docs/BUILD-WINDOW.md).

The existing repository history is preserved. Review dated commits with:

```sh
git log --all --date=iso-strict --format='%h %ad %s'
```

The history includes original development and later source synchronization
commits. A synchronization commit is not a claim that all imported code was first
written on that date. Event build-window eligibility must be checked against the
organizer's actual start/end dates and any rules about pre-existing work. No
commits should be fabricated, backdated, or rewritten to imply eligibility.

## GitHub safety

Do not commit private keys, `.env` files, database URLs, wallet seed phrases,
session secrets, user exports, or deployment credentials. Conversation uploads,
local agent state, and private application data are not part of the source export.
The contract address and WalletConnect project ID in frontend source are public
configuration, not private keys. Before redistributing code or artifacts, review
both the working tree and any history included in the distribution.

## Chain status

See [chain verification notes](docs/CHAIN-STATUS.md) for the evidence available
when those notes were written. Current CHOG Genesis admission is separate from
the planned MoFeet NFT collection, which is not an active admission route.
Payment integration checks are not an independent contract audit or proof of
deployed source equivalence. Review wallet transactions before signing.

## Documentation

- [Three-minute judge walkthrough](docs/DEMO.md)
- [Architecture and trust boundaries](docs/ARCHITECTURE.md)
- [Verification and known limitations](docs/VERIFICATION.md)
- [GitHub Actions activation](docs/CI.md)
- [Reviewer and build-window guide](docs/BUILD-WINDOW.md)
- [Full product and architecture guide](docs/PROJECT_GUIDE.md)
- [Chain status and integration limits](docs/CHAIN-STATUS.md)
- [Launch readiness notes](docs/LAUNCH-READINESS.md)
- [Testing instructions](scripts/testing/README.md)
- [Third-party attribution and licensing qualifications](THIRD_PARTY_NOTICES.md)
- [Contributing](CONTRIBUTING.md)
- [Security reporting](SECURITY.md)

Operational and verification notes describe the evidence available when written.
They should not be treated as independent security audits or guarantees.