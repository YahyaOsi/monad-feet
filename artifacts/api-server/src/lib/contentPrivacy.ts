import type { Request, RequestHandler } from "express";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { privacyRequirements } from "./privacyRequirements";
import { db, mediaObjectsTable, postsTable, privatePostsTable, usersTable, subscriptionsTable, subscriptionPaymentsTable } from "@workspace/db";

export async function viewerId(req: Request): Promise<number | null> {
  const wallet = req.headers["x-wallet-address"];
  if (typeof wallet !== "string") return null; // populated by protectApi only
  const [user] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.walletAddress, wallet));
  return user?.id ?? null;
}

const paymentMatches = and(
  sql`lower(${subscriptionsTable.txHash}) = ${subscriptionPaymentsTable.txHash}`,
  eq(subscriptionPaymentsTable.subscriberId, subscriptionsTable.subscriberId),
  eq(subscriptionPaymentsTable.creatorId, subscriptionsTable.creatorId));
const activeSubscription = sql`${subscriptionsTable.expiresAt} > now() AND ${subscriptionsTable.pricePerMonth} > 0`;

export async function publicSubscriberCounts(creatorIds: number[]) {
  if (!creatorIds.length) return new Map<number, number>();
  const rows = await db.select({ creatorId: subscriptionsTable.creatorId,
    count: sql<number>`count(distinct ${subscriptionsTable.subscriberId})::int` })
    .from(subscriptionsTable).innerJoin(subscriptionPaymentsTable, paymentMatches)
    .where(and(inArray(subscriptionsTable.creatorId, creatorIds), activeSubscription))
    .groupBy(subscriptionsTable.creatorId);
  return new Map(rows.map(row => [row.creatorId, row.count]));
}

export async function verifiedCreatorIds(userId: number): Promise<Set<number>> {
  return new Set((await verifiedCreatorExpiries(userId)).keys());
}

async function verifiedCreatorExpiries(userId: number): Promise<Map<number, Date>> {
  const rows = await db.select({ creatorId: subscriptionsTable.creatorId, expiresAt: subscriptionsTable.expiresAt }).from(subscriptionsTable)
    .innerJoin(subscriptionPaymentsTable, paymentMatches)
    .where(and(eq(subscriptionsTable.subscriberId, userId), activeSubscription));
  return new Map(rows.map(row => [row.creatorId, row.expiresAt]));
}

export async function canReadCreator(userId: number | null, creatorId: number): Promise<boolean> {
  return userId !== null && (userId === creatorId || (await verifiedCreatorIds(userId)).has(creatorId));
}

// Reject noncanonical paths rather than letting URL/GCS normalization select a
// different object. Remote URLs are not accepted as managed storage aliases.
export function canonicalObjectPath(value: string): string | null {
  const path = value.startsWith("/api/storage/") ? value.slice("/api/storage".length) : value;
  return /^\/objects\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(path) &&
    !path.split("/").some(segment => segment === "." || segment === "..") ? path : null;
}

export function mediaKey(value: string): string {
  const direct = canonicalObjectPath(value);
  if (direct) return direct;
  try {
    const url = new URL(value, "https://local.invalid");
    const pathname = decodeURIComponent(url.pathname);
    const managed = canonicalObjectPath(pathname);
    if (managed) return managed;
    const privateDir = process.env.PRIVATE_OBJECT_DIR?.replace(/\/+$/, "");
    if (url.hostname === "storage.googleapis.com" && privateDir && pathname.startsWith(`${privateDir}/`)) {
      const path = canonicalObjectPath(`/objects/${pathname.slice(privateDir.length + 1)}`);
      if (path) return path;
    }
    if (pathname.startsWith("/api/storage/public-objects/")) return pathname;
    // Query/hash variations of a private external URL are not public aliases.
    if (/^https?:/.test(url.protocol) && !value.startsWith("/")) return `${url.origin}${pathname}`;
  } catch { /* Invalid legacy values remain untrusted exact references. */ }
  return value;
}

type Evidence = { owners: Set<number>; private: boolean; privatePublished: boolean; public: boolean; teaser: boolean; trustedOwner?: number; binding?: string };
const MAX_EVIDENCE_ROWS = 500;
const MAX_EVIDENCE_CANDIDATES = 1_200;
const evidenceInFlight = new Map<string, Promise<Map<string, Evidence>>>();

function evidenceCandidates(values: string[]): string[] {
  const candidates = new Set<string>();
  const add = (value: string) => {
    if (value.length > 4_096) throw new Error("Media reference exceeds the lookup limit");
    if (candidates.size >= MAX_EVIDENCE_CANDIDATES && !candidates.has(value)) {
      throw new Error("Too many media aliases to authorize safely");
    }
    candidates.add(value);
  };
  const privateDir = process.env.PRIVATE_OBJECT_DIR?.replace(/\/+$/, "");
  for (const value of values) {
    add(value);
    const key = mediaKey(value);
    add(key);
    if (key.startsWith("/objects/")) {
      add(`/api/storage${key}`);
      if (privateDir) add(`https://storage.googleapis.com${privateDir}${key.slice("/objects".length)}`);
    }
    if (key.startsWith("/api/storage/public-objects/")) add(key.slice("/api".length));
    if (key.startsWith("/storage/public-objects/")) add(`/api${key}`);
    try {
      const url = new URL(value);
      add(`${url.origin}${url.pathname}`);
      add(`${url.origin}${decodeURIComponent(url.pathname)}`);
    } catch { /* Non-URLs are covered by their exact and normalized keys. */ }
  }
  return [...candidates];
}

export function mediaEvidence(values: string[]): Promise<Map<string, Evidence>> {
  if (!values.length) return Promise.resolve(new Map());
  const candidates = evidenceCandidates(values);
  const key = JSON.stringify([...candidates].sort());
  const current = evidenceInFlight.get(key);
  if (current) return current;
  const pending = readMediaEvidence(candidates).finally(() => {
    if (evidenceInFlight.get(key) === pending) evidenceInFlight.delete(key);
  });
  evidenceInFlight.set(key, pending);
  return pending;
}

async function readMediaEvidence(candidates: string[]): Promise<Map<string, Evidence>> {
  const map = new Map<string, Evidence>();
  function add(url: string | null, owner: number, privateRef: boolean, publicRef: boolean, privatePublished = false, teaser = false) {
    if (!url) return;
    const key = mediaKey(url);
    const entry = map.get(key) ?? { owners: new Set<number>(), private: false, privatePublished: false, public: false, teaser: false };
    entry.owners.add(owner);
    entry.private ||= privateRef;
    entry.public ||= publicRef;
    entry.privatePublished ||= privatePublished;
    entry.teaser ||= teaser;
    map.set(key, entry);
  }
  const [posts, privatePosts, profiles, objects] = await Promise.all([
    db.select({ url: postsTable.imageUrl, teaserUrl: postsTable.teaserImageUrl,
      owner: postsTable.authorId, paid: postsTable.isPaid, confirmed: postsTable.chainVerifiedAt })
      .from(postsTable).where(or(inArray(postsTable.imageUrl, candidates), inArray(postsTable.teaserImageUrl, candidates)))
      .limit(MAX_EVIDENCE_ROWS + 1),
    db.select({ url: privatePostsTable.imageUrl, owner: privatePostsTable.creatorId }).from(privatePostsTable)
      .where(inArray(privatePostsTable.imageUrl, candidates)).limit(MAX_EVIDENCE_ROWS + 1),
    db.select({ url: usersTable.avatarUrl, owner: usersTable.id }).from(usersTable)
      .where(inArray(usersTable.avatarUrl, candidates)).limit(MAX_EVIDENCE_ROWS + 1),
    db.select().from(mediaObjectsTable).where(inArray(mediaObjectsTable.objectPath, candidates))
      .limit(MAX_EVIDENCE_ROWS + 1),
  ]);
  if ([posts, privatePosts, profiles, objects].some(rows => rows.length > MAX_EVIDENCE_ROWS)) {
    throw new Error("Media authorization evidence exceeds the lookup limit");
  }
  for (const p of posts) {
    add(p.url, p.owner, p.paid, !p.paid && !!p.confirmed, p.paid && !!p.confirmed);
    if (p.paid && p.confirmed) add(p.teaserUrl, p.owner, false, false, false, true);
  }
  for (const p of privatePosts) add(p.url, p.owner, true, false, true);
  for (const p of profiles) add(p.url, p.owner, false, true);
  for (const o of objects) {
    add(o.objectPath, o.ownerId, o.visibility === "private", false);
    const e = map.get(mediaKey(o.objectPath))!;
    e.trustedOwner = o.ownerId;
    e.binding = o.visibility;
  }
  return map;
}

export function mayReadMedia(e: Evidence | undefined, viewer: number | null, subscribed: Set<number>): boolean {
  if (!e || e.owners.size !== 1) return false;
  const owner = [...e.owners][0];
  if (viewer === owner) return true;
  if (e.private) return e.privatePublished && subscribed.has(owner);
  // Unbound uploads are never downloadable by other users.
  return e.binding === "teaser" ? e.teaser : e.binding !== "unbound" && e.public;
}

// A single conditional UPDATE arbitrates concurrent conflicting bindings.
// Provenance cannot be claimed from user metadata or a legacy URL.
type ImageVisibility = "public" | "private" | "teaser";

export async function assertImageBinding(url: string, ownerId: number, visibility: ImageVisibility): Promise<string | null> {
  const path = canonicalObjectPath(url);
  if (!path) {
    // Public remote images remain supported, but cannot alias private references.
    const key = mediaKey(url);
    if (visibility === "public" && /^https:\/\//.test(url) && !url.includes("storage.googleapis.com") &&
        !key.startsWith("/objects/") && !key.startsWith("/api/storage/") &&
        !(await mediaEvidence([url])).get(key)?.private) return null;
    throw new Error("Use a newly uploaded managed image for this content");
  }
  const evidence = (await mediaEvidence([url])).get(path);
  if (!evidence || evidence.owners.size !== 1 || evidence.trustedOwner !== ownerId ||
      (evidence.binding !== "unbound" && evidence.binding !== visibility) ||
      (visibility === "private" ? evidence.public || evidence.teaser :
        evidence.private || (visibility === "teaser" ? evidence.public : evidence.teaser))) {
    throw new Error("Image ownership or visibility conflicts with this use");
  }
  return path;
}

export async function bindApprovedImage(path: string | null, ownerId: number, visibility: ImageVisibility,
  executor: Pick<typeof db, "update">): Promise<void> {
  if (!path) return;
  const rows = await executor.update(mediaObjectsTable).set({ visibility })
    .where(and(eq(mediaObjectsTable.objectPath, path), eq(mediaObjectsTable.ownerId, ownerId),
      sql`${mediaObjectsTable.visibility} in ('unbound', ${visibility})`)).returning();
  if (!rows.length) throw new Error("Image binding conflict");
}

export async function bindNewImage(url: string, ownerId: number, visibility: ImageVisibility): Promise<void> {
  await bindApprovedImage(await assertImageBinding(url, ownerId, visibility), ownerId, visibility, db);
}

export async function preservePrivateBinding(url: string, ownerId: number): Promise<void> {
  // Retain a private tombstone even for remote legacy images, so deleting the
  // private post cannot turn an old public/avatar alias into a public image.
  const path = mediaKey(url);
  await db.insert(mediaObjectsTable).values({ objectPath: path, ownerId, visibility: "private" })
    .onConflictDoUpdate({ target: mediaObjectsTable.objectPath, set: { visibility: "private" } });
}

// Last-mile JSON protection also covers avatars, analytics, search results and
// historical notification snippets. Never trust a caller's subscription flag.
export const privateResponses: RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.vary("Cookie");
  const send = res.json.bind(res);
  res.json = ((body: unknown) => {
    const required = privacyRequirements(body);
    // Health, counts, mutation acknowledgements and errors contain no fields
    // this sanitizer can transform. Keep their no-store policy without scans.
      if (required.overflow) {
        res.status(503);
        return send({ error: "Content authorization lookup limit exceeded" });
      }
      if (!required.needed) return send(body);
    void (async () => {
      const viewer = await viewerId(req);
      const expires = viewer === null ? new Map<number, Date>() : await verifiedCreatorExpiries(viewer);
      const subscribed = new Set(expires.keys());
        const evidence = required.media ? await mediaEvidence(required.mediaUrls) : new Map<string, Evidence>();
      const posts = required.postIds.length ? await db.select({ id: postsTable.id, author: postsTable.authorId, isPaid: postsTable.isPaid, confirmed: postsTable.chainVerifiedAt })
        .from(postsTable).where(inArray(postsTable.id, required.postIds)) : [];
      const unpublished = new Map(posts.filter(p => !p.confirmed).map(p => [p.id, p.author]));
      const hidden = Symbol("unpublished");
      const liveIds = new Set(posts.map(p => p.id));
      const paidAuthors = new Map(posts.filter(p => p.isPaid).map(p => [p.id, p.author]));
      const allowed = (owner: number) => viewer === owner || subscribed.has(owner);
      function clean(value: unknown): unknown {
        if (Array.isArray(value)) return value.map(clean).filter(v => v !== hidden);
        if (!value || typeof value !== "object" || value instanceof Date) return value;
        const row = { ...(value as Record<string, unknown>) };
        if (typeof row.authorId === "number" && typeof row.id === "number" && !("postId" in row) &&
          unpublished.has(row.id) && viewer !== unpublished.get(row.id)) return hidden;
        if (row.source === "private" && typeof row.creatorId === "number" && viewer !== row.creatorId) return hidden;
        const owner = typeof row.authorId === "number" && typeof row.id === "number" && !("postId" in row)
          ? paidAuthors.get(row.id) : undefined;
        if (owner !== undefined) {
          row.isPaid = true;
          row.isSubscribedToAuthor = allowed(owner);
          if (viewer !== owner && expires.has(owner)) row.accessExpiresAt = expires.get(owner);
          else delete row.accessExpiresAt;
        }
        if (owner !== undefined && !allowed(owner)) {
          row.content = ""; row.imageUrl = null; row.onChainTxHash = null; row.likedByMe = false; row.isSubscribedToAuthor = false;
        }
        if (row.resourceType === "post" && typeof row.resourceId === "number") {
          const author = paidAuthors.get(row.resourceId);
          if (!liveIds.has(row.resourceId) || (unpublished.has(row.resourceId) && viewer !== unpublished.get(row.resourceId)) ||
            (author !== undefined && !allowed(author))) {
            row.body = "Activity on an unavailable or exclusive post"; row.title = "Post activity";
          }
        }
        for (const [key, val] of Object.entries(row)) {
          if (/url$/i.test(key) && typeof val === "string") {
            const imageKey = mediaKey(val);
            const path = canonicalObjectPath(imageKey);
            const e = evidence.get(imageKey);
            if (key === "teaserImageUrl") {
              if (!path || !e?.teaser || e.private || e.binding !== "teaser" || !mayReadMedia(e, null, new Set())) row[key] = null;
            } else if ((path || e?.private) && !mayReadMedia(e, viewer, subscribed)) row[key] = null;
          } else { const cleaned = clean(val); row[key] = cleaned === hidden ? null : cleaned; }
        }
        return row;
      }
      const result = clean(body);
      if (result === hidden) { res.status(404); send({ error: "Post is not published" }); }
      else send(result);
    })().catch(err => { req.log.error({ err }, "Privacy response failed"); res.status(503); send({ error: "Content authorization unavailable" }); });
    return res;
  }) as typeof res.json;
  next();
};