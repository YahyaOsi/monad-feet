# HTTPS and wallet abuse review

## Scope and evidence

Reviewed on November 18, 2026. Deployment metadata reported a public Autoscale
deployment with a successful build, primary URL `https://monadfeet.social`,
and additional URLs `https://mofeet.app` and
`https://monad-social-hub.replit.app`.

Only nine public GET requests were attempted: HTTPS `/` and `/api/healthz`,
plus HTTP `/`, on each host. There were no production authentication requests,
wallet signatures, database changes, load tests, configuration changes or
publishing actions.

| Host | HTTPS home and health | HSTS on both HTTPS responses | HTTP root |
| --- | --- | --- | --- |
| monadfeet.social | 200, normal certificate validation passed | `max-age=63072000; includeSubDomains` | 301 to `https://monadfeet.social:443/` |
| mofeet.app | 200, normal certificate validation passed | `max-age=63072000; includeSubDomains` | 301 to `https://mofeet.app:443/` |
| monad-social-hub.replit.app | 200, normal certificate validation passed | `max-age=63072000; includeSubDomains` | Connection to port 80 failed from the workspace |

The failed HTTP connection on the generated hostname does not prove that its
redirect is missing everywhere. HTTPS worked. Recheck from another network if
that hostname will be advertised.

The API responses also included `X-Content-Type-Options: nosniff` and
`Referrer-Policy: no-referrer`. HSTS already comes from the hosting edge, including
on the static website; adding it only to Express would not govern the static
home page. The observed header does not include `preload`, and no preload-list
membership was checked. Keep the edge behavior through the domain migration.

## Trusted client identity

The API does not configure Express `trust proxy`. Express therefore derives
`req.ip` from the immediate socket peer and ignores forwarded client IP values.
The local HTTP regression test confirms that changing `X-Forwarded-For`,
`X-Real-IP`, `Forwarded`, or `X-Forwarded-Proto` does not change that identity,
protocol, or rate-limit bucket.

This is evidence of application policy, **not** evidence of the production
proxy chain or proof that different visitors have distinct limit buckets.
Behind a reverse proxy, many visitors can share a socket-peer bucket. No
production diagnostic endpoint was added and no visitor IP addresses were
collected. Official documentation search did not establish a trusted-hop
count, authenticated client-IP header, or overwrite contract for this deployment.

Do not set `trust proxy = true`, copy the leftmost forwarded address, or guess a
hop count. Such changes can let callers forge their limit identity. Before
changing this policy, obtain the hosting edge's documented header handling,
trusted proxy boundary and alternate ingress behavior. Confirm them using a
restricted diagnostic path or approved edge observability, with only synthetic
requests and without persisting visitor identities. Never publish an IP echo
endpoint as a substitute.

## Current wallet controls

* Challenges: five per minute per socket-peer/wallet pair, plus 100 per minute
  per socket peer, within each process.
* Verification: 100 attempts per minute per socket peer, within each process.
* Counters are memory bounded and use a fixed one-minute window. They reset
  on process restart and are not shared between Autoscale instances.
* Challenge requests check origin and wallet syntax first; verification checks
  origin, budget, message length and signature shape before signature work.
* Challenges bind the wallet, exact message, origin and expiry. Successful
  verification atomically consumes the challenge and rotates the session.
* Production session cookies are host-only, Secure, HttpOnly, SameSite=Lax,
  and scoped to `/api`. Origin validation requires HTTPS in production.
  These controls are preserved; they do not replace bot or abuse limits.

The limiter was extracted into a dependency-free module without changing
budgets, key construction, expiry or route ordering. Regression tests cover
the current boundary, capacity, independent-process behavior and forwarded
header spoofing. This is not a shared-limiter implementation.

## Shared limiter decision

**A shared limiter is warranted for this Autoscale deployment.** Current limits
are local backstops, not reliable site-wide per-visitor budgets. Two local
limiter instances accept independent budgets for the same key. Shared proxies
can also cause false throttling for unrelated mobile visitors.

Recommended staged rollout:

1. Establish the trusted client-IP contract first. Normalize IPv4/IPv6 identities
   with a documented policy; do not consume arbitrary request headers.
2. Prefer an owner-configured edge rule for the challenge and verification
   routes before application or RPC work. If edge controls are unavailable,
   evaluate an atomic shared store with expiry and bounded keys. Reusing the
   existing database requires an explicit schema and capacity review, not
   startup DDL or a new database provider.
3. Apply a shared per-wallet budget as well as a verified-client budget. Wallet
   rotation must not bypass all limits; shared NAT users must not be locked out
   by a very small global proxy bucket. Keep separate challenge/verify budgets,
   clear 429 responses and Retry-After guidance.
4. Validate multi-instance concurrency, expiry, store failure behavior, IPv6,
   forged headers, network changes and legitimate mobile retries in isolation.
   Do not threshold-test the production endpoints.
5. Obtain owner approval for edge/service configuration and publish explicitly.
   Preserve the local backstop. Roll back only the new rule/store policy if
   legitimate sign-ins regress; never roll back nonce, receipt or session checks.

Shared enforcement and the hosting proxy identity contract remain unresolved
production-hardening items. The review is complete; neither is represented as
already deployed or proven by HTTPS responses.

## Reproduction

Run `pnpm run test:unit` for isolated limiter, origin and wallet-session tests.
Run `pnpm run typecheck` for the workspace check.

Repeat the live header checks only after retrieving current deployment metadata.
For each verified hostname, use `curl --max-time 15 -D - -o /dev/null` on the
HTTPS root, HTTPS health route and HTTP root. Do not use `-k`: certificate
validation is part of the check. Do not send cookies, credentials or challenge
requests. Header checks do not verify real wallet signing or payment settlement.
