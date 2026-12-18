// Synthetic API responses for browser tests only. Used behind the fail-closed
// request interceptor; never imported into the application.
export function communityFixture(user) {
  const postId = 90010, actorId = 90002;
  const date = "2026-10-09T23:59:59.999Z";
  const cutoff = "2026-10-10T00:00:00.000Z";
  const post = { id: postId, authorId: user.id, authorName: user.name, authorUsername: user.username,
    content: "Synthetic community post", createdAt: date, likeCount: 0, isPaid: false };
  const comment = (id, content, parentCommentId, authorId = user.id) => ({
    id, content, parentCommentId, authorId, postId, authorName: authorId === user.id ? user.name : "Synthetic Actor",
    createdAt: new Date(Date.parse(date) + id * 1000).toISOString(),
  });
  const state = {
    now: Date.parse("2026-10-09T23:59:00Z"), claims: [], eventRequests: 0, eventFailure: false,
    eventLabel: "Synthetic registration", commentFailure: null,
    comments: [comment(1, "Parent comment", null), comment(2, "First sibling", 1, actorId),
      comment(3, "Second sibling", 1, actorId), comment(4, "Deep reply", 2, actorId)],
    notices: [
      { id: 1, type: "system", title: "Synthetic reply notification", body: "A new reply", actorId, actorName: "Synthetic Actor", resourceType: "post", resourceId: postId, read: false, createdAt: date },
      { id: 2, type: "system", title: "Your week on Monad Feet", body: `DIGEST:${JSON.stringify({
        postsThisWeek: 2, likesEarned: 7, newSubscribers: 1, currentStreak: 4, totalPoints: 1234, peakRank: 3,
      })}`, read: false, createdAt: date },
    ],
  };
  let nextId = 5;
  const ok = body => ({ body, status: 200 });
  const error = (status, message) => ({ body: { error: message }, status });
  const bonus = () => {
    const utcDay = new Date(state.now).toISOString().slice(0, 10);
    return { utcDay, nextResetAt: new Date(Date.parse(utcDay) + 86400000).toISOString(),
      task: { id: utcDay === "2026-10-09" ? "comment" : "post", title: utcDay === "2026-10-09" ? "Write a comment" : "Publish a post",
        description: "Synthetic daily task", target: 1, points: 25, href: "/feed" },
      progress: 1, eligible: true, claimed: state.claims.includes(utcDay) };
  };
  return { state, handle(url, method, raw) {
    const path = url.pathname;
    if (path === `/api/posts/${postId}` && method === "GET") return ok(post);
    if (path === `/api/posts/${postId}/comments`) {
      if (state.commentFailure === method) return error(503, "Synthetic comment outage");
      if (method === "GET") return ok(state.comments);
      if (method === "POST") {
        const { content, parentCommentId } = JSON.parse(raw ?? "{}");
        if (!content || (parentCommentId != null && !state.comments.some(c => c.id === parentCommentId))) return error(400, "Invalid comment");
        const created = comment(nextId++, content, parentCommentId);
        state.comments.push(created);
        return { body: created, status: 201 };
      }
    }
    if (method === "DELETE" && /^\/api\/comments\/\d+$/.test(path)) {
      if (state.commentFailure === method) return error(503, "Synthetic comment outage");
      const deleted = state.comments.find(c => c.id === Number(path.split("/").at(-1)));
      if (!deleted) return error(404, "Comment not found");
      if (deleted.authorId !== user.id) return error(403, "Not allowed");
      state.comments = state.comments.filter(c => c !== deleted).map(c => c.parentCommentId === deleted.id
        ? { ...c, parentCommentId: deleted.parentCommentId } : c);
      return { status: 204 };
    }
    if (path === "/api/rewards/daily" && method === "GET") return ok(bonus());
    if (path === "/api/rewards/daily" && method === "POST") {
      const current = bonus();
      if (!current.claimed) state.claims.push(current.utcDay);
      return ok(bonus());
    }
    if (path === "/api/notifications" && method === "GET") return ok({
      notifications: state.notices, unreadCount: state.notices.filter(n => !n.read).length,
      preferences: { likesEnabled: true, subscriptionsEnabled: true, badgesEnabled: true, systemEnabled: true },
    });
    if (path === "/api/notifications/preferences" && method === "GET") return ok({});
    if (/^\/api\/notifications\/\d+\/read$/.test(path) && ["POST", "PATCH", "PUT"].includes(method)) {
      const item = state.notices.find(n => n.id === Number(path.split("/").at(-2)));
      if (item) item.read = true;
      return ok({ success: true });
    }
    if (method !== "GET") return null;
    if (path === `/api/public/profiles/${user.id}` || path === `/api/public/profiles/${user.username}`)
      return ok({ ...user, createdAt: date, canonicalHandle: user.username, followerCount: 0, followingCount: 0, subscriberCount: 0 });
    if ([String(actorId), "synthetic_actor"].some(slug => path === `/api/public/profiles/${slug}`))
      return ok({ id: actorId, name: "Synthetic Actor", username: "synthetic_actor", canonicalHandle: "synthetic_actor",
        createdAt: cutoff, followerCount: 0, followingCount: 0, subscriberCount: 0 });
    if (path === "/api/badges") return ok(Number(url.searchParams.get("userId")) === user.id
      ? [{ id: 1, badgeType: "early_beta", label: "Early Beta User", description: "Joined before the cutoff", createdAt: date }] : []);
    if (path === "/api/posts") return ok({ posts: [], nextCursor: null });
    if (path === "/api/subscriptions") return ok([]);
    if (path === "/api/feed/summary") return ok({});
    if (path === "/api/chain/events") {
      state.eventRequests++;
      if (state.eventFailure) return error(503, "Synthetic event outage");
      const at = new Date(state.now).toISOString();
      const event = { id: "event-1", at, kind: "registration", label: state.eventLabel, sublabel: "Synthetic event only" };
      return ok({ latestBlock: String(state.eventRequests), updatedAt: at, events: [event, event] });
    }
    return null;
  } };
}
