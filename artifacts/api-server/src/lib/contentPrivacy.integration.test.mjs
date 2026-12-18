// Run from workspace root: pnpm --filter @workspace/api-server run test:privacy
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import pg from "../../../../lib/db/node_modules/pg/lib/index.js";

test("production HTTP handlers: paid content, provenance, aliases, deletion and cache isolation", {
  skip: process.env.RUN_DATABASE_TESTS !== "1" || process.env.NODE_ENV === "production",
}, async t => {
  // No production access, chain RPC, real payments or real object downloads.
  // Clone table structure, never data; fixtures live in an isolated schema.
  const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const schema = `privacy_test_${randomBytes(8).toString("hex")}`;
  const originalURL = process.env.DATABASE_URL;
  let server, appPool;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const { rows: tables } = await admin.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    for (const { tablename: table } of tables) {
      assert.match(table, /^[a-z_][a-z0-9_]*$/);
      await admin.query(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    // Serial defaults must not advance sequences in the real development data.
    const { rows: serials } = await admin.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = $1 AND column_default LIKE 'nextval%'", [schema]);
    for (const { table_name: table, column_name: col } of serials) {
      assert.match(col, /^[a-z_][a-z0-9_]*$/);
      const seq = `${table}_${col}_fixture_seq`;
      await admin.query(`CREATE SEQUENCE "${schema}"."${seq}"`);
      await admin.query(`ALTER SEQUENCE "${schema}"."${seq}" OWNED BY "${schema}"."${table}"."${col}"`);
      await admin.query(`ALTER TABLE "${schema}"."${table}" ALTER COLUMN "${col}" SET DEFAULT nextval('"${schema}"."${seq}"')`);
    }
    const url = new URL(originalURL);
    url.searchParams.set("options", `-c search_path=${schema}`);
    process.env.DATABASE_URL = url.toString();
    process.env.LOG_LEVEL = "silent";
    process.env.PRIVATE_OBJECT_DIR = "/fixture-bucket/private";
    const { pool } = await import("@workspace/db");
    appPool = pool;
    // Prior security schema additions may not yet be deployed to development.
    // Create them only inside this isolated test schema.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS verified_registrations(user_id integer PRIMARY KEY REFERENCES users(id), tx_hash text NOT NULL UNIQUE, verified_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS wallet_sessions(token_hash text PRIMARY KEY, wallet_address text NOT NULL, expires_at timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS subscription_payments(tx_hash text PRIMARY KEY, subscriber_id integer NOT NULL REFERENCES users(id), creator_id integer NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now());
    `);
    const { ensurePublicationSchema } = await import("./publicationSchema.ts");
    await ensurePublicationSchema();
    const { ObjectStorageService, ObjectNotFoundError } = await import("./objectStorage.ts");
    let downloads = 0, nextUpload = 0;
    const missing = new Set();
    ObjectStorageService.prototype.uploadManagedImage = async (source) => {
      let size = 0;
      for await (const chunk of source) size += chunk.length;
      return { objectPath: `/objects/uploads/new-${++nextUpload}`, size };
    };
    ObjectStorageService.prototype.getObjectEntityFile = async path => {
      if (missing.has(path)) throw new ObjectNotFoundError();
      return { name: path };
    };
    ObjectStorageService.prototype.searchPublicObject = async path => ({
      name: path.startsWith("private/") ? path : `assets/${path}`, bucket: { name: "fixture-bucket" },
    });
    ObjectStorageService.prototype.downloadObject = async file => {
      downloads++;
      const body = file.name === "/objects/uploads/approved-teaser" ? "PUBLIC_TEASER_BYTES" : "PRIVATE_IMAGE_BYTES";
      return new Response(body, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" } });
    };
    const { default: app } = await import("../app.ts");
    server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const people = [];
    for (let i = 0; i < 8; i++) {
      const wallet = `0x${randomBytes(20).toString("hex")}`, token = randomBytes(32).toString("hex");
      const tx = `0x${randomBytes(32).toString("hex")}`;
      const { rows: [u] } = await pool.query("INSERT INTO users(wallet_address,username,name,registration_tx_hash) VALUES($1,$2,$2,$3) RETURNING id", [wallet, `privacy_${i}`, tx]);
      await pool.query("INSERT INTO verified_registrations(user_id,tx_hash) VALUES($1,$2)", [u.id, tx]);
      await pool.query("INSERT INTO wallet_sessions(token_hash,wallet_address,expires_at) VALUES($1,$2,now()+interval '1 hour')",
        [createHash("sha256").update(token).digest("hex"), wallet]);
      people.push({ id: u.id, wallet, token });
    }
    const [owner, subscriber, outsider, expired, unpaid, wrongCreator, wrongHash, wrongSubscriber] = people;
    const ownerEmail = `owner-${randomBytes(4).toString("hex")}@example.invalid`;
    await pool.query("UPDATE users SET email=$1, subscription_price=2 WHERE id=$2", [ownerEmail, owner.id]);
    for (const person of [subscriber, expired, unpaid, wrongCreator, wrongHash, wrongSubscriber]) {
      const hash = `0x${randomBytes(32).toString("hex")}`;
      await pool.query("INSERT INTO subscriptions(subscriber_id,creator_id,price_per_month,tx_hash,expires_at) VALUES($1,$2,1,$3,$4)",
        [person.id, owner.id, hash, new Date(Date.now() + (person === expired ? -10000 : 600000))]);
      if (person !== unpaid) await pool.query("INSERT INTO subscription_payments(tx_hash,subscriber_id,creator_id) VALUES($1,$2,$3)",
        [person === wrongHash ? `0x${randomBytes(32).toString("hex")}` : hash, person === wrongSubscriber ? outsider.id : person.id, person === wrongCreator ? outsider.id : owner.id]);
    }
    const { rows: [paid] } = await pool.query("INSERT INTO posts(content,image_url,author_id,is_paid) VALUES('PAID_SECRET','/api/storage/objects/uploads/legacy', $1,true) RETURNING id", [owner.id]);
    const { rows: [publicPost] } = await pool.query("INSERT INTO posts(content,image_url,author_id,is_paid) VALUES('PUBLIC_TEXT','/api/storage/objects/uploads/public', $1,false) RETURNING id", [owner.id]);
    await pool.query("INSERT INTO posts(content,image_url,author_id,is_paid) VALUES('PUBLIC_ALIAS','/objects/uploads/legacy',$1,false), ('EXTERNAL_SECRET','https://external.invalid/private.png',$1,true), ('OTHER_AUTHOR_POST',NULL,$2,false)", [owner.id, outsider.id]);
    const { rows: [publicComment] } = await pool.query("INSERT INTO comments(post_id,author_id,content) VALUES($1,$2,'PUBLIC_COMMENT') RETURNING id", [publicPost.id, outsider.id]);
    // Synthetic published fixtures in this isolated schema only. Live records
    // must continue to obtain this evidence through receipt verification.
    await pool.query("UPDATE posts SET chain_verified_at=now()");
    await pool.query("INSERT INTO comments(post_id,author_id,content) VALUES($1,$2,'PAID_COMMENT_SECRET')", [paid.id, owner.id]);
    await pool.query("INSERT INTO private_posts(content,image_url,creator_id) VALUES('PRIVATE_POST_SECRET','/objects/uploads/private-post',$1)", [owner.id]);
    await pool.query("UPDATE users SET avatar_url='/api/storage/objects/uploads/legacy' WHERE id=$1", [owner.id]);
    await pool.query("INSERT INTO notifications(user_id,type,title,body,resource_id,resource_type) VALUES($1,'system','PAID_SECRET','PAID_SECRET',$2,'post')", [outsider.id, paid.id]);
    async function request(path, person = outsider, method = "GET", body) {
      const response = await fetch(`${base}/api${path}`, { method, headers: {
        ...(person ? { cookie: `mf_session=${person.token}` } : {}),
        origin: base, "content-type": "application/json",
      }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const text = await response.text();
      return { status: response.status, text, headers: response.headers, json: () => JSON.parse(text) };
    }
    await t.test("sitemaps expose only verified canonical creators and confirmed free post URLs", async () => {
      const stamp = "2026-10-01T01:02:03.000Z";
      const { rows: [draft] } = await pool.query(
        "INSERT INTO posts(content,author_id,is_paid) VALUES('HIDDEN_SITEMAP_SECRET',$1,false) RETURNING id", [owner.id]);
      const { rows: [legacy] } = await pool.query(
        "INSERT INTO users(wallet_address,username) VALUES($1,'legacy_sitemap') RETURNING id",
        [`0x${randomBytes(20).toString("hex")}`]);
      const { rows: [legacyPost] } = await pool.query(
        "INSERT INTO posts(content,author_id,chain_verified_at) VALUES('LEGACY_SECRET',$1,now()) RETURNING id", [legacy.id]);
      const { rows: [mismatch] } = await pool.query(
        "INSERT INTO users(wallet_address,username,registration_tx_hash) VALUES($1,'mismatch_sitemap',$2) RETURNING id",
        [`0x${randomBytes(20).toString("hex")}`, `0x${randomBytes(32).toString("hex")}`]);
      await pool.query("INSERT INTO verified_registrations(user_id,tx_hash) VALUES($1,$2)",
        [mismatch.id, `0x${randomBytes(32).toString("hex")}`]);
      await pool.query("INSERT INTO posts(content,author_id,chain_verified_at) VALUES('MISMATCH_SECRET',$1,now())", [mismatch.id]);
      try {
        await pool.query("UPDATE posts SET created_at=$1 WHERE id=$2", [stamp, publicPost.id]);
        const anon = await request("/public/sitemap?kind=posts", null);
        assert.equal(anon.status, 200, anon.text);
        assert.deepEqual((await request("/public/sitemap?kind=posts", owner)).json(), anon.json());
        assert.deepEqual((await request("/public/sitemap?kind=posts", subscriber)).json(), anon.json());
        assert.ok(anon.json().entries.some(e => e.path === `/post/${publicPost.id}` && e.lastmod === stamp));
        for (const id of [paid.id, draft.id, legacyPost.id]) {
          assert.ok(!anon.json().entries.some(e => e.path === `/post/${id}`));
        }
        assert.match(anon.headers.get("cache-control"), /no-store/);
        const profiles = await request("/public/sitemap?kind=profiles", null);
        assert.equal(profiles.status, 200, profiles.text);
        assert.ok(profiles.json().entries.some(e => e.path === "/profile/privacy_0"));
        assert.ok(!profiles.text.includes("legacy_sitemap") && !profiles.text.includes("mismatch_sitemap"));
        assert.deepEqual((await request("/public/sitemap?kind=profiles", owner)).json(), profiles.json());
        for (const entry of [...profiles.json().entries, ...anon.json().entries]) {
          assert.deepEqual(Object.keys(entry).sort(), ["lastmod", "path"]);
        }
        assert.doesNotMatch(anon.text + profiles.text, /SECRET|wallet|email|subscriber|image|content|0x/);
        // Normalized duplicate handles use numeric canonical routes, as public profiles do.
        await pool.query("UPDATE users SET username=' PRIVACY_0 ' WHERE id=$1", [subscriber.id]);
        const ambiguous = await request("/public/sitemap?kind=profiles", null);
        assert.ok(ambiguous.json().entries.some(e => e.path === `/profile/${owner.id}`));
        await pool.query("UPDATE users SET username='privacy_1' WHERE id=$1", [subscriber.id]);
        const reserved = await pool.query("UPDATE users SET username='me' WHERE id=$1 RETURNING id", [owner.id]);
        assert.ok(reserved.rowCount);
        assert.ok((await request("/public/sitemap?kind=profiles", null)).json().entries.some(e => e.path === `/profile/${owner.id}`));
        await pool.query("UPDATE users SET username='privacy_0' WHERE id=$1", [owner.id]);
        const before = (await request("/public/sitemap?kind=posts", null)).json().entries.length;
        const inserted = await pool.query(`INSERT INTO posts(content,author_id,chain_verified_at)
          SELECT 'SITEMAP_FIXTURE',$1,now() FROM generate_series(1,501) RETURNING id`, [owner.id]);
        try {
          const first = (await request("/public/sitemap?kind=posts&page=1", null)).json().entries;
          const second = (await request("/public/sitemap?kind=posts&page=2", null)).json().entries;
          assert.equal(first.length, 500);
          assert.equal(second.length, before + 1);
          assert.equal(new Set([...first, ...second].map(e => e.path)).size, before + 501);
          assert.equal((await request("/public/sitemap?kind=index", null)).json().pages.posts, 2);
          assert.deepEqual((await request("/public/sitemap?kind=posts&page=100", null)).json().entries, []);
        } finally { await pool.query("DELETE FROM posts WHERE id=ANY($1::integer[])", [inserted.rows.map(r => r.id)]); }
        for (const query of ["", "kind=private", "kind=posts&page=0", "kind=posts&page=101",
          "kind=posts&page=1.5", "kind=index&page=2", "kind=posts&page=1&page=2"]) {
          assert.equal((await request(`/public/sitemap?${query}`, null)).status, 400, query);
        }
      } finally {
        await pool.query("UPDATE users SET username='privacy_0' WHERE id=$1", [owner.id]);
        await pool.query("UPDATE users SET username='privacy_1' WHERE id=$1", [subscriber.id]);
        await pool.query("DELETE FROM posts WHERE id=$1 OR author_id=ANY($2::integer[])", [draft.id, [legacy.id, mismatch.id]]);
        await pool.query("DELETE FROM verified_registrations WHERE user_id=$1", [mismatch.id]);
        await pool.query("DELETE FROM users WHERE id=ANY($1::integer[])", [[legacy.id, mismatch.id]]);
      }
    });
    await t.test("founding badges require an explicit cutoff and matching pre-cutover registration evidence", async () => {
      const { grantFoundingMemberBadge, readFoundingCutover } = await import("./foundingMember.ts");
      const date = (s) => readFoundingCutover(`2026-10-${s}T00:00:00Z`);
      assert.equal(readFoundingCutover(undefined), null);
      assert.equal(readFoundingCutover("2026-02-30T00:00:00Z"), null);
      assert.equal(readFoundingCutover("2026-10-10"), null);
      const cutoff = date("10"), now = date("11"), before = date("09");
      await pool.query("UPDATE users SET created_at=$1 WHERE id=ANY($2::integer[])", [before, [owner.id, subscriber.id, outsider.id]]);
      await pool.query("UPDATE verified_registrations SET verified_at=$1 WHERE user_id=$2", [before, owner.id]);
      await pool.query("UPDATE verified_registrations SET verified_at=$1 WHERE user_id=$2", [cutoff, subscriber.id]);
      await pool.query("UPDATE verified_registrations SET verified_at=$1, tx_hash=$2 WHERE user_id=$3", [before, `0x${randomBytes(32).toString("hex")}`, outsider.id]);
      await grantFoundingMemberBadge(owner.id, null, now);
      await grantFoundingMemberBadge(owner.id, cutoff, before);
      assert.equal((await pool.query("SELECT id FROM badges WHERE badge_type='og_founding_member'")).rows.length, 0);
      await Promise.all([
        grantFoundingMemberBadge(owner.id, cutoff, now),
        grantFoundingMemberBadge(owner.id, cutoff, now),
        grantFoundingMemberBadge(subscriber.id, cutoff, now),
        grantFoundingMemberBadge(outsider.id, cutoff, now),
      ]);
      const result = await pool.query("SELECT user_id, label FROM badges WHERE badge_type='og_founding_member'");
      assert.deepEqual(result.rows, [{ user_id: owner.id, label: "OG Founding Member" }]);
      // Restore the ordinary access evidence for the remaining fixture cases.
      await pool.query("UPDATE verified_registrations v SET tx_hash=u.registration_tx_hash FROM users u WHERE u.id=v.user_id AND u.id=$1", [outsider.id]);
    });
    await t.test("signed sessions and legacy registration hashes alone never authorize content", async () => {
      // Isolated fixture only: keep its legacy users.registration_tx_hash intact.
      const unverified = people[people.length - 1];
      const { rows: [evidence] } = await pool.query("SELECT tx_hash FROM verified_registrations WHERE user_id=$1", [unverified.id]);
      const { rows: [subscription] } = await pool.query(
        "SELECT tx_hash FROM subscriptions WHERE subscriber_id=$1 AND creator_id=$2", [unverified.id, owner.id]);
      const entitlementHash = `0x${randomBytes(32).toString("hex")}`;
      await pool.query("UPDATE subscriptions SET tx_hash=$1 WHERE subscriber_id=$2 AND creator_id=$3",
        [entitlementHash, unverified.id, owner.id]);
      await pool.query("INSERT INTO subscription_payments(tx_hash,subscriber_id,creator_id) VALUES($1,$2,$3)",
        [entitlementHash, unverified.id, owner.id]);
      try {
        await pool.query("DELETE FROM verified_registrations WHERE user_id=$1", [unverified.id]);
        const before = downloads;
        const post = await request(`/posts/${paid.id}`, unverified);
        assert.equal(post.status, 200, post.text);
        assert.equal(post.json().content, "");
        assert.equal(post.json().imageUrl, null);
        assert.equal(post.json().isSubscribedToAuthor, false);
        assert.equal((await request("/posts?view=subscribed", unverified)).status, 401);
        assert.equal((await request("/storage/objects/uploads/legacy", unverified)).status, 403);
        assert.equal(downloads, before);
      } finally {
        await pool.query("DELETE FROM subscription_payments WHERE tx_hash=$1", [entitlementHash]);
        await pool.query("UPDATE subscriptions SET tx_hash=$1 WHERE subscriber_id=$2 AND creator_id=$3",
          [subscription.tx_hash, unverified.id, owner.id]);
        // Restore this synthetic fixture for the independent entitlement matrix.
        await pool.query("INSERT INTO verified_registrations(user_id,tx_hash) VALUES($1,$2)", [unverified.id, evidence.tx_hash]);
      }
    });
    await t.test("owner and receipt-backed active subscriber read; all other access states fail closed", async () => {
      for (const person of people) {
        const allowed = person === owner || person === subscriber;
        const before = downloads;
        const file = await request("/storage/objects/uploads/legacy", person);
        assert.equal(file.status, allowed ? 200 : 403);
        assert.equal(downloads - before, allowed ? 1 : 0);
        assert.equal(file.headers.get("cache-control"), "private, no-store");
        assert.match(file.headers.get("vary"), /Cookie/);
        const post = await request(`/posts/${paid.id}`, person);
        assert.equal(post.status, 200);
        assert.equal(post.text.includes("PAID_SECRET"), allowed);
        assert.equal(post.json().imageUrl !== null, allowed);
        assert.equal(post.json().isSubscribedToAuthor, allowed);
        const privatePost = await request(`/private-posts?creatorId=${owner.id}`, person);
        assert.equal(privatePost.status, allowed ? 200 : 403);
        // Unsigned historical private posts remain visible only to their author.
        assert.equal(privatePost.text.includes("PRIVATE_POST_SECRET"), person === owner);
      }
      const before = downloads;
      assert.equal((await request("/storage/objects/uploads/legacy", null)).status, 403);
      assert.equal(downloads, before);
      const anon = await request("/storage/objects/uploads/legacy", null);
      assert.equal(anon.headers.get("cache-control"), "private, no-store");
      assert.match(anon.headers.get("vary"), /Cookie/);
    });
    await t.test("analytics are owner-only, including subscriber identities and financial aggregates", async () => {
      const own = await request(`/users/${owner.id}/analytics`, owner);
      assert.equal(own.status, 200, own.text);
      assert.ok(Array.isArray(own.json().recentSubscribers));
      assert.ok(own.json().recentSubscribers.length > 0);
      assert.ok("totalRevenueMon" in own.json());
      assert.ok(own.json().topPosts.some(post => post.id === paid.id && post.content === "PAID_SECRET"));
      for (const person of [subscriber, outsider]) {
        const denied = await request(`/users/${owner.id}/analytics`, person);
        assert.equal(denied.status, 403);
        assert.deepEqual(denied.json(), { error: "Analytics are available only to their owner" });
        for (const field of ["recentSubscribers", "subscriberName", "subscriberUsername", "subscriberId", "totalRevenueMon", "monthlyRevenueMon", "topPosts", "PAID_SECRET"]) {
          assert.ok(!denied.text.includes(field), field);
        }
      }
    });
    await t.test("list, trending, summary, search, avatars and notification snippets", async () => {
      for (const path of ["/posts", "/trending", "/feed/summary", "/notifications", "/leaderboard", "/search?q=SECRET"]) {
        const response = await request(path);
        assert.equal(response.status, 200, path + response.text);
        assert.ok(!response.text.includes("PAID_SECRET"), path);
        assert.ok(!response.text.includes("EXTERNAL_SECRET"), path);
        assert.ok(!response.text.includes("external.invalid/private.png"), path);
        assert.ok(!response.text.includes("/objects/uploads/legacy"), path);
      }
      assert.equal((await request("/search?q=PAID_SECRET")).json().posts.length, 0);
      assert.equal((await request("/search?q=PAID_SECRET", subscriber)).json().posts.length, 1);
      assert.equal((await request(`/posts/${paid.id}/comments`)).status, 403);
      assert.equal((await request(`/posts/${paid.id}/comments`, subscriber)).status, 200);
    });
    await t.test("anonymous discovery and profiles expose only public fields and confirmed public projections", async () => {
      const global = await request("/posts", null);
      assert.equal(global.status, 200, global.text);
      assert.doesNotMatch(global.text, /PAID_SECRET|\/objects\/uploads\/legacy/);
      assert.match(global.headers.get("cache-control"), /no-store/);
      assert.equal((await request("/posts?authorId=invalid", null)).status, 400);
      assert.equal((await request("/posts?authorId=0", null)).status, 400);
      assert.equal((await request("/posts?authorId=2147483648", null)).status, 400);
      assert.equal((await request("/posts?view=subscribed", null)).status, 401);
      assert.equal((await request("/posts?view=subscribed", expired)).json().total, 0);
      const following = await request("/posts?view=subscribed", subscriber);
      assert.equal(following.status, 200, following.text);
      assert.ok(following.json().posts.every(p => p.authorId === owner.id));
      assert.ok(following.json().posts.some(p => p.id === paid.id && p.content === "PAID_SECRET" &&
        Date.parse(p.accessExpiresAt) > Date.now()));
      const exclusive = await request("/posts?view=exclusive", null);
      assert.equal(exclusive.status, 200, exclusive.text);
      assert.ok(exclusive.json().posts.every(p => p.isPaid && p.content === "" && p.imageUrl === null &&
        p.accessExpiresAt === undefined && p.onChainTxHash === null));
      assert.equal((await request("/posts/2147483648", null)).status, 401);
      assert.equal((await request("/users/2147483648", null)).status, 401);
      assert.equal((await request("/posts?authorId=2147483648")).status, 400);
      const feed = await request(`/posts?authorId=${owner.id}`, null);
      assert.equal(feed.status, 200, feed.text);
      const feedBody = feed.json();
      assert.ok(feedBody.posts.length > 0);
      assert.ok(feedBody.posts.every(post => post.authorId === owner.id));
      const { rows: [{ count: expectedTotal }] } = await pool.query("SELECT count(*)::int AS count FROM posts WHERE author_id=$1", [owner.id]);
      assert.equal(feedBody.total, expectedTotal);
      const cursorPage = await request(`/posts?authorId=${owner.id}&cursor=${publicPost.id}`, null);
      assert.equal(cursorPage.status, 200, cursorPage.text);
      assert.ok(cursorPage.json().posts.every(post => post.authorId === owner.id && post.id < publicPost.id));
      assert.equal(cursorPage.json().total, expectedTotal);

      const publicDetail = await request(`/posts/${publicPost.id}`, null);
      assert.equal(publicDetail.status, 200, publicDetail.text);
      assert.equal(publicDetail.json().content, "PUBLIC_TEXT");
      const comments = await request(`/posts/${publicPost.id}/comments`, null);
      assert.equal(comments.status, 200, comments.text);
      assert.ok(comments.json().some(comment => comment.id === publicComment.id && comment.content === "PUBLIC_COMMENT"));

      const publicProfile = await request(`/users/${owner.id}`, null);
      assert.equal(publicProfile.status, 200, publicProfile.text);
      assert.equal(publicProfile.json().email, undefined);
      assert.equal(publicProfile.json().walletAddress, null);
      assert.equal(publicProfile.json().registrationTxHash, undefined);
      assert.equal(publicProfile.json().streakPoints, undefined);
      const handle = await request("/public/profiles/Privacy_0", null);
      assert.equal(handle.status, 200, handle.text);
      assert.equal(handle.json().canonicalHandle, "privacy_0");
      assert.equal(handle.json().activeSubscriberCount, 1);
      assert.equal((await request("/public/profiles/me", null)).status, 404);
      assert.equal((await request(`/users/${owner.id}`, owner)).json().email, ownerEmail);
      assert.equal((await request(`/users/${owner.id}`, outsider)).json().email, undefined);
      const featured = await request("/public/featured-creators", null);
      assert.equal(featured.status, 200, featured.text);
      assert.equal(featured.json().find(creator => creator.id === owner.id)?.activeSubscriberCount, 1);

      const price = await request(`/subscriptions/price/${owner.id}`, null);
      assert.equal(price.status, 200, price.text);
      assert.deepEqual(price.json(), { creatorId: owner.id, pricePerMonth: 2 });
    });
    await t.test("paid JSON, comments and managed media remain protected for anonymous viewers", async () => {
      const post = await request(`/posts/${paid.id}`, null);
      assert.equal(post.status, 200, post.text);
      assert.equal(post.json().content, "");
      assert.equal(post.json().imageUrl, null);
      assert.equal(post.json().isSubscribedToAuthor, false);
      assert.equal(post.json().isPaid, true);

      const comments = await request(`/posts/${paid.id}/comments`, null);
      assert.equal(comments.status, 403);
      assert.ok(!comments.text.includes("PAID_COMMENT_SECRET"));
      const before = downloads;
      assert.equal((await request("/storage/objects/uploads/legacy", null)).status, 403);
      assert.equal(downloads, before);
      assert.equal((await request("/storage/objects/uploads/public", null)).status, 200);
      assert.equal((await request("/storage/public-objects/logo.png", null)).status, 200);
    });
    await t.test("text-only drafts and distinctly bound teaser media cannot expose originals before or after publication", async () => {
      const { postCommitment } = await import("./socialChain.ts");
      const { bindNewImage } = await import("./contentPrivacy.ts");
      const teaserPath = "/objects/uploads/approved-teaser";
      const originalPath = "/objects/uploads/draft-original";
      await pool.query("INSERT INTO media_objects(object_path,owner_id,visibility) VALUES($1,$3,'unbound'),($2,$3,'unbound')",
        [teaserPath, originalPath, owner.id]);
      const payload = { content: "DRAFT_BODY_PRIVATE", isPaid: true, teaserText: "PUBLIC_APPROVED_TEASER",
        teaserImageUrl: `/api/storage${teaserPath}` };
      const draft = await request("/posts/prepare", owner, "POST", payload);
      assert.equal(draft.status, 200, draft.text);
      const prepared = draft.json();
      assert.equal(prepared.imageUrl, "");
      assert.equal(prepared.contentUri, postCommitment(prepared.postId, owner.wallet, payload.content, "", true,
        { text: payload.teaserText, imageUrl: payload.teaserImageUrl }));
      assert.equal((await request("/posts/prepare", owner, "POST", {})).status, 400);
      for (const data of [
        { ...payload, isPaid: false },
        { ...payload, teaserText: payload.content },
        { ...payload, teaserText: `https://example.invalid${originalPath}` },
        { ...payload, imageUrl: teaserPath },
      ]) assert.equal((await request("/posts/prepare", owner, "POST", data)).status, 400);
      assert.equal((await request("/posts/prepare", outsider, "POST", payload)).status, 400);
      assert.equal((await request(`/posts/${prepared.postId}`, null)).status, 404);
      await bindNewImage(originalPath, owner.id, "private");
      await bindNewImage(teaserPath, owner.id, "teaser");
      assert.equal((await request(`/storage${teaserPath}`, null)).status, 403);
      assert.equal((await request(`/storage${originalPath}`, subscriber)).status, 403);
      // Synthetic receipt-backed rows are fixture-only. Do not submit transactions.
      await pool.query("UPDATE posts SET teaser_text=$1,teaser_image_url=$2 WHERE id=$3",
        [payload.teaserText, payload.teaserImageUrl, paid.id]);
      const teaser = await request(`/storage${teaserPath}`, null);
      assert.equal(teaser.status, 200, teaser.text);
      assert.equal(teaser.text, "PUBLIC_TEASER_BYTES");
      assert.match(teaser.headers.get("cache-control"), /no-store/);
      for (const person of [null, outsider, expired, unpaid]) {
        const drop = await request(`/posts/${paid.id}`, person);
        assert.match(drop.text, /PUBLIC_APPROVED_TEASER/);
        assert.doesNotMatch(drop.text, /PAID_SECRET|uploads\/legacy|accessExpiresAt/);
      }
      assert.equal((await request(`/posts/${paid.id}`, owner)).json().content, "PAID_SECRET");
      assert.equal((await request(`/posts/${paid.id}`, subscriber)).json().content, "PAID_SECRET");
      const edit = await request("/users/me", owner, "PUT", {
        walletAddress: owner.wallet, subscriptionDescription: "A public description of what’s included.",
      });
      assert.equal(edit.status, 200, edit.text);
      assert.equal((await request("/public/profiles/privacy_0", null)).json().subscriptionDescription,
        "A public description of what’s included.");
    });
    await t.test("unrelated private, account, search and write routes stay authenticated", async () => {
      const protectedReads = [
        "/private-posts?creatorId=" + owner.id,
        `/users/${owner.id}/analytics`,
        "/users/me",
        "/users/search?q=owner",
        "/search?q=PUBLIC_TEXT",
        "/feed/summary",
        "/wallet/balance",
        "/subscriptions",
        "/subscriptions/price",
        "/notifications",
        "/notifications/preferences",
        "/dm/muted",
        "/dm/conversations",
        `/dm/${owner.id}`,
      ];
      for (const path of protectedReads) {
        assert.equal((await request(path, null)).status, 401, path);
      }
      const protectedWrites = [
        ["POST", "/posts"],
        ["DELETE", `/posts/${publicPost.id}`],
        ["POST", `/posts/${publicPost.id}/like`],
        ["DELETE", `/posts/${publicPost.id}/like`],
        ["PATCH", `/posts/${publicPost.id}/anchor`],
        ["POST", `/posts/${publicPost.id}/comments`],
        ["DELETE", `/comments/${publicComment.id}`],
        ["POST", "/private-posts"],
        ["PUT", "/storage/uploads"],
        ["POST", "/subscriptions"],
        ["POST", "/subscriptions/quote"],
        ["PUT", "/subscriptions/price"],
        ["PUT", "/users/me"],
        ["POST", "/notifications/read-all"],
        ["POST", "/notifications/1/read"],
        ["PUT", "/notifications/preferences"],
        ["POST", `/dm/mute/${owner.id}`],
        ["DELETE", `/dm/mute/${owner.id}`],
        ["PUT", "/dm/settings"],
        ["DELETE", `/dm/conversations/${owner.id}`],
        ["POST", `/dm/${owner.id}`],
      ];
      for (const [method, path] of protectedWrites) {
        assert.equal((await request(path, null, method, {})).status, 401, `${method} ${path}`);
      }
    });
    await t.test("legacy ambiguity, unknown paths, canonicalization and public route bypass", async () => {
      await pool.query("INSERT INTO posts(content,image_url,author_id) VALUES('ambiguous','/objects/uploads/ambiguous',$1),('ambiguous','/objects/uploads/ambiguous',$2)", [owner.id, outsider.id]);
      for (const path of ["/storage/objects/uploads/ambiguous", "/storage/objects/uploads/unknown", "/storage/objects/uploads/%6cegacy", "/storage/objects/uploads/%252e%252e/legacy", "/storage/objects/uploads/%2flegacy", "/storage/public-objects/private/uploads/legacy"]) {
        const before = downloads;
        const r = await request(path);
        assert.ok(r.status >= 400, path);
        assert.equal(downloads, before, path);
      }
      assert.equal((await request("/storage/objects/uploads/public")).status, 200);
      assert.equal((await request("/storage/public-objects/logo.png")).status, 200);
      missing.add("/objects/uploads/public");
      const before = downloads;
      assert.equal((await request("/storage/objects/uploads/public")).status, 404);
      assert.equal(downloads, before);
    });
    await t.test("trusted upload owner, unbound access, cross-owner forgery and immutable visibility", async () => {
      const putImage = (contentType, name = "photo.png") => fetch(`${base}/api/storage/uploads`, {
        method: "PUT",
        headers: { cookie: `mf_session=${owner.token}`, origin: base, "content-type": contentType,
          "x-upload-name": name, "x-owner-id": String(outsider.id), "x-visibility": "public" },
        body: Buffer.from("fixture"),
      });
      const beforeUpload = nextUpload;
      const rejected = await putImage("image/svg+xml");
      assert.equal(rejected.status, 400);
      assert.equal(rejected.headers.get("x-content-type-options"), "nosniff");
      assert.equal(nextUpload, beforeUpload);
      const upload = await putImage("image/png");
      assert.equal(upload.status, 201);
      const path = (await upload.json()).objectPath;
      const { rows: [binding] } = await pool.query("SELECT * FROM media_objects WHERE object_path=$1", [path]);
      assert.equal(binding.owner_id, owner.id);
      assert.equal(binding.visibility, "unbound");
      assert.equal((await request(`/storage${path}`)).status, 403);
      const ownedImage = await request(`/storage${path}`, owner);
      assert.equal(ownedImage.status, 200);
      assert.equal(ownedImage.headers.get("content-security-policy"), "sandbox; default-src 'none'");
      const create = (person, imageUrl, isPaid) => request("/posts/prepare", person, "POST", { content: "NEW_SECRET", imageUrl, isPaid });
      assert.equal((await request("/posts", owner, "POST", { authorWalletAddress: owner.wallet, content: "NEW_SECRET", imageUrl: path, isPaid: true })).status, 400);
      assert.equal((await create(outsider, path, false)).status, 400);
      assert.equal((await create(owner, "https://external.invalid/new.png", true)).status, 400);
      assert.equal((await create(owner, "data:image/png;base64,AA", true)).status, 400);
      assert.equal((await create(owner, path, true)).status, 200);
      const { bindNewImage } = await import("./contentPrivacy.ts");
      await bindNewImage(path, owner.id, "private");
      assert.equal((await create(owner, path, false)).status, 400);
      assert.equal((await request("/users/me", owner, "PUT", { walletAddress: owner.wallet, avatarUrl: path })).status, 400);
      assert.equal((await create(outsider, "/objects/uploads/legacy", false)).status, 400);
      assert.equal((await create(outsider, "https://another.invalid/api/storage/objects/uploads/legacy", false)).status, 400);
      assert.equal((await create(owner, "https://external.invalid/private.png?alias=1", false)).status, 400);
      assert.equal((await request("/private-posts", outsider, "POST", { creatorWalletAddress: outsider.wallet, content: "claim", imageUrl: path })).status, 405);
      const secondUpload = await putImage("image/png", "other.png");
      assert.equal(secondUpload.status, 201);
      const secondPath = (await secondUpload.json()).objectPath;
      const race = await Promise.allSettled([
        bindNewImage(secondPath, owner.id, "private"),
        bindNewImage(secondPath, owner.id, "public"),
      ]);
      assert.deepEqual(race.map(r => r.status).sort(), ["fulfilled", "rejected"]);
    });
    await t.test("private-post and GCS legacy references override public aliases without relabeling", async () => {
      await pool.query("INSERT INTO posts(content,image_url,author_id,is_paid) VALUES('alias','/objects/uploads/private-post',$1,false),('GCS_SECRET','https://storage.googleapis.com/fixture-bucket/private/uploads/gcs',$1,true)", [owner.id]);
      assert.equal((await request("/storage/objects/uploads/gcs", subscriber)).status, 403);
      await pool.query("UPDATE posts SET chain_verified_at=now() WHERE content='GCS_SECRET'");
      for (const path of ["/storage/objects/uploads/private-post", "/storage/objects/uploads/gcs"]) {
        const before = downloads;
        assert.equal((await request(path)).status, 403);
        assert.equal(downloads, before);
        assert.equal((await request(path, subscriber)).status, 200);
      }
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM media_objects WHERE object_path IN ('/objects/uploads/gcs','/objects/uploads/private-post')")).rows[0].n, 0);
    });
    await t.test("deletion never declassifies legacy private/public aliases", async () => {
      assert.equal((await request(`/posts/${paid.id}`, owner, "DELETE")).status, 405);
      assert.equal((await request(`/posts/${paid.id}`, owner)).status, 200);
      assert.ok(!(await request("/notifications")).text.includes("PAID_SECRET"));
      const before = downloads;
      assert.equal((await request("/storage/objects/uploads/legacy")).status, 403);
      assert.equal(downloads, before);
      assert.equal((await request("/storage/objects/uploads/legacy", subscriber)).status, 200);
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (appPool) await appPool.end();
    process.env.DATABASE_URL = originalURL;
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});