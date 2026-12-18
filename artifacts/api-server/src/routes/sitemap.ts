import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { GetPublicSitemapQueryParams, GetPublicSitemapResponse } from "@workspace/api-zod";
import { publicProfilePath } from "@workspace/db/publicProfilePath";

const router: IRouter = Router();
const PAGE_SIZE = 500;
const MAX_URLS = PAGE_SIZE * 100;

// Match the public projection's registration proof, not a wallet or a legacy
// registration hash alone. Never read private_posts, drafts, or content/media.
const creators = sql`from users u inner join verified_registrations v
  on v.user_id = u.id and v.tx_hash = lower(u.registration_tx_hash)
  where exists (select 1 from posts p where p.author_id = u.id and p.chain_verified_at is not null)`;
const posts = sql`from posts p inner join users u on u.id = p.author_id
  inner join verified_registrations v on v.user_id = u.id and v.tx_hash = lower(u.registration_tx_hash)
  where p.chain_verified_at is not null and p.is_paid = false`;

router.get("/public/sitemap", async (req, res) => {
  const query = GetPublicSitemapQueryParams.safeParse(req.query);
  if (!query.success) { res.status(400).json({ error: "Invalid sitemap page" }); return; }
  const { kind, page = 1 } = query.data;
  // Enforce integer semantics even if generated numeric coercion changes.
  if (!Number.isInteger(page)) { res.status(400).json({ error: "Invalid sitemap page" }); return; }
  if (kind === "index") {
    if (page !== 1) { res.status(400).json({ error: "Invalid index page" }); return; }
    const counts = await db.execute<{ profiles: number; posts: number }>(sql`select
      (select count(*)::int from (select u.id ${creators} limit ${MAX_URLS}) c) as profiles,
      (select count(*)::int from (select p.id ${posts} limit ${MAX_URLS}) c) as posts`);
    res.json(GetPublicSitemapResponse.parse({ entries: [], pages: {
      profiles: Math.ceil(counts.rows[0].profiles / PAGE_SIZE),
      posts: Math.ceil(counts.rows[0].posts / PAGE_SIZE),
    } }));
    return;
  }
  const offset = (page - 1) * PAGE_SIZE;
  if (kind === "profiles") {
    const rows = await db.execute<{ id: number; handle: string | null; updated_at: Date }>(sql`
      select u.id, u.updated_at, case when
        (select count(*) from users other where lower(trim(other.username)) = lower(trim(u.username))) = 1
        then lower(trim(u.username)) else null end as handle
      ${creators} order by u.id desc limit ${PAGE_SIZE} offset ${offset}`);
    // There is no reliable public profile-change-only timestamp. Use the real
    // stored update timestamp; never synthesize lastmod from request/cache time.
    res.json(GetPublicSitemapResponse.parse({ entries: rows.rows.map(row => ({
      path: publicProfilePath(row.id, row.handle), lastmod: new Date(row.updated_at).toISOString(),
    })) }));
  } else {
    const rows = await db.execute<{ id: number; created_at: Date }>(sql`
      select p.id, p.created_at ${posts} order by p.id desc limit ${PAGE_SIZE} offset ${offset}`);
    // Published posts are immutable; created_at is their real modification date.
    res.json(GetPublicSitemapResponse.parse({ entries: rows.rows.map(row => ({
      path: `/post/${row.id}`, lastmod: new Date(row.created_at).toISOString(),
    })) }));
  }
});

export default router;
