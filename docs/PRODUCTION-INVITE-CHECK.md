# Production routing and invitation check

On November 18, 2026, deployment metadata showed a successful public autoscale
build. The primary metadata URL, `https://monadfeet.social`, redirects its
frontend to `https://mofeet.app`. The canonical landing rendered at 390×844
in Chromium; `/`, `/app`, `/api/healthz` and `/api/auth/session` returned 200.
Guest `/api/users/me` returned 401.

An empty authentication challenge request on the canonical HTTPS origin reached
input validation (400); the old origin and HTTP origin returned 403. None of
these probes created a wallet challenge. Session responses were private and
non-cacheable. The application configures `mf_session` with `HttpOnly`,
`SameSite=Lax`, `Path=/api`, no `Domain`, and `Secure` in production. A live signed
cookie was not issued or inspected.

Read-only production metadata confirmed the user, invitation, wallet session,
challenge, and verified registration schema needed for this check. Aggregate
counts showed 61 members, 178 invites, 30 team invites, and 14 unused team
invites. No code values were selected. This database is populated: the
fresh-install exactly-one condition does not apply.

The preceding 24 hours showed startup success messages and six older
`Invitation bootstrap failed` messages, most recently at 13:43 UTC. Their
trigger was not established. The 30-minute error query was empty at the time of
the check. The current unused team invites do not need recovery. Do not rerun
the development seed script or reset production to clear a historical warning.
If the message recurs, inspect that revision’s adjoining database/startup logs
and confirm reachability and schema with metadata-only reads before proposing
a fix. On a genuinely empty installation, confirm both users and invites are
empty, apply the reviewed schema through Publish, then check that the normal
bootstrap created exactly one unused team invite using counts only.

The workspace's newer `post_drafts.submission_version` column was absent from
production. Before publishing the new draft recovery build, review the
managed schema diff for the additive draft columns, then verify the columns
and owner-only recovery route after the owner approves Publish. No production
schema, account, invitation, or session records were modified in this check.
