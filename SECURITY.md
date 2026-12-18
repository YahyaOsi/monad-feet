# Security policy

## Reporting a vulnerability

Do not publish an exploit, private content, wallet information, credentials,
or user data in a public issue or pull request.

If GitHub displays a **Report a vulnerability** option in this repository's
Security tab, use it. That feature is not assumed to be enabled.
Otherwise, contact the maintainer through the project's official
[X account](https://x.com/mofeetapp) to arrange a private reporting channel
before sending sensitive details.

Provide the affected version or commit, a concise description, potential
impact, and safe reproduction steps using accounts and data you control.
Do not include keys, seed phrases, session cookies, or private member data.

## Safe testing boundaries

- Do not test against other users' accounts or subscriber content.
- Do not send funds or execute mainnet actions to demonstrate a report.
- Do not perform disruptive scanning, denial-of-service, social engineering,
  or destructive database operations.
- Use isolated fixtures or your own disposable test environment.

This policy is not authorization to attack a deployed service and does not
establish a bug bounty, payment promise, response SLA, or legal safe harbor.

## Maintenance and assurance

The actively maintained source is the current `main` branch; no historical
release has a guaranteed security support period. Historical hackathon
snapshots remain available for review, not as a recommendation for deployment.

Automated checks and source review do not establish that the application or
contracts are audited. A test passing with a mocked provider is not proof of
successful real-wallet authentication, payment settlement, or reward delivery.
See [verification boundaries](docs/VERIFICATION.md).

## Application security boundaries

| Area | Practice and remaining limits |
| --- | --- |
| Secrets and Git | Keep private keys, database credentials and server tokens in secrets, never in `VITE_` variables or logs. If a secret is committed, revoke or rotate it first; coordinate any history rewrite separately. |
| Database and encryption | The browser calls the API, not PostgreSQL. Do not add a public database key. Server record checks remain necessary; PostgreSQL row-level security would require a separate role and tenancy design. Do not assume application-level encryption for content, and do not store unnecessary sensitive data. |
| Authentication and abuse | Wallet signatures replace passwords. Use server-verified identity and same-origin writes, expiring one-use challenges and hashed session tokens. Production cookies are `Secure`, `HttpOnly` and `SameSite=Lax`. The login rate limiter is per process; if abuse warrants it, use a shared edge limiter after verifying proxy IP handling and avoiding wallet lockouts. |
| Inputs, queries and responses | Validate request bodies, identifiers and query strings on the server. Derive owner, sender and entitlement from trusted evidence, not client fields. Use parameterized Drizzle queries, render user text without raw HTML, and expose only fields authorized for the viewer. |
| Uploads | Managed images allow PNG, JPEG, GIF, WebP and AVIF, up to 10 MiB. Check declared metadata before signing and stored MIME type and size before serving, and sandbox managed image responses. These checks do not inspect image bytes or enforce a byte quota at the direct storage upload endpoint. |
| Headers and HTTPS | Keep API content-type, referrer and frame protections. Production HTTPS and any site-wide HSTS policy belong at the hosting edge. Check the published domain rather than forcing redirects based on untrusted forwarding headers. |
| Dependency checks | Run `pnpm run check:security` after dependency changes. Confirm fixes in the lockfile and exercise affected integrations. Track unpatched findings instead of suppressing them. |
