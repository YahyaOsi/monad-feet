import { applySeoHead, escapeHtml } from "./seoHtml.ts";
import { canonicalUrl, isPublicShare, normalizeSeoPath } from "./seo.ts";
import { safeShareReturnPath } from "./shareNavigation.ts";
import { publicProfilePath, publicProfileHandle } from "../../../../lib/db/src/publicProfilePath.ts";

export type ShareRoute = { kind: "feed" | "profile" | "post"; path: string; slug: string; card: boolean; creator?: string };
type Preview = {
  title: string; description: string; label: string; name: string; handle: string;
  avatar: string | null; illustration: string | null; subscribers?: number; locked?: boolean;
  profilePath?: string; notes?: string; links?: { path: string; text: string }[];
  likes?: number; replies?: { author: string; content: string }[]; replyCount?: number;
  featured?: { path: string; text: string }[]; bio?: string; totalPosts?: number; price?: string;
};
type Profile = {
  id: number; name?: string | null; username?: string | null; canonicalHandle?: string | null; avatarUrl?: string | null;
  subscriptionDescription?: string | null; activeSubscriberCount?: number; postCount?: number; totalLikes?: number;
  bio?: string | null;
  subscriptionPrice?: number | null;
};
type Post = {
  id: number; publicationConfirmed?: boolean; isPaid?: boolean; authorId: number; authorName?: string | null;
  authorUsername?: string | null; authorAvatarUrl?: string | null; content?: string; imageUrl?: string | null;
  teaserText?: string | null; teaserImageUrl?: string | null; likeCount?: number;
};
type PublicComment = { authorName?: string | null; authorUsername?: string | null; content?: string };
type LoadResult = { status: 200; preview: Preview } | { status: 302; path: string } | { status: 404 | 503 };

export function matchShareRoute(pathname: string): ShareRoute | null {
  const path = normalizeSeoPath(pathname);
  if (path === "/feed") return { kind: "feed", path, slug: "", card: false };
  const creatorPost = path.match(/^\/([^/]+)\/([1-9]\d*)$/);
  if (creatorPost && publicProfileHandle(creatorPost[1]) && isPublicShare(path)) {
    return { kind: "post", path, slug: creatorPost[2], creator: creatorPost[1], card: false };
  }
  const card = path.match(/^\/share-card\/(profile|post)\/([^/]+)\.png$/);
  const page = path.match(/^\/(profile|post)\/([^/]+)$/);
  const match = card ?? page;
  if (!match) return null;
  const kind = match[1] === "profile" ? "profile" : "post";
  return { kind, path: `/${kind}/${match[2]}`, slug: match[2], card: !!card };
}

const api = async <T>(origin: string, path: string): Promise<T | null> => {
  const response = await fetch(new URL(`/api${path}`, origin), {
    credentials: "omit", redirect: "error", cache: "no-store",
    headers: { accept: "application/json" }, signal: AbortSignal.timeout(4_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Public API unavailable");
  return await response.json() as T;
};

const managedImage = /^\/api\/storage\/objects\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)*$/;
export function safePreviewImage(value: string | null | undefined): string | null {
  if (!value || /[\\%]/.test(value.split("?", 1)[0])) return null;
  if (managedImage.test(value) && !value.split("/").some(p => p === "." || p === "..")) return value;
  if (!/^https:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    // Signed URLs and alternative hosts for managed storage never go in HTML.
    if (url.username || url.password || url.search || url.hash || url.hostname === "storage.googleapis.com" ||
        /^\/(?:api\/storage|objects)\//.test(url.pathname)) return null;
    return url.href;
  } catch { return null; }
}

const text = (value: string | null | undefined, limit = 160) =>
  Array.from((value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()).slice(0, limit).join("");
const nameOf = (name?: string | null, handle?: string | null) => text(name || handle, 70) || "MoFeet creator";
const count = (value: number | undefined) => Number.isSafeInteger(value) && value! >= 0 ? value : undefined;
const confirmed = (posts?: Post[]) => (posts ?? []).filter(p => p.publicationConfirmed === true);
const postLink = (post: Post) => ({
  path: `/post/${post.id}`,
  text: (post.isPaid ? text(post.teaserText, 90) : text(post.content, 90)) ||
    (post.isPaid ? "Exclusive drop" : "Public post"),
});

export async function loadSharePage(route: ShareRoute, origin: string, search = ""): Promise<LoadResult> {
  if (!isPublicShare(route.path)) return { status: 404 };
  search = search.replace(/^\?/, "");
  try {
    if (route.kind === "feed") {
      const view = new URLSearchParams(search).get("view");
      const subscribed = view === "subscribed";
      const exclusive = view === "exclusive";
      const latest = !subscribed && !exclusive;
      const [profiles, page] = await Promise.all([
        subscribed || latest ? null : api<Profile[]>(origin, "/public/featured-creators"),
        subscribed ? null : api<{ posts: Post[] }>(origin, `/posts?limit=6${exclusive ? "&view=exclusive" : ""}`),
      ]);
      return { status: 200, preview: {
        title: "Discover creators and exclusive drops | MoFeet",
        description: "Browse creator profiles, public posts, and previews of subscriber-only drops on MoFeet.",
        label: subscribed ? "Subscribed" : latest ? "Latest posts" : "Exclusive Drops",
        notes: subscribed ? "Sign in to see posts from your active subscriptions." : undefined,
        name: "Discover MoFeet", handle: "", avatar: null, illustration: null,
        featured: profiles?.map(p => ({ path: publicProfilePath(p.id), text: nameOf(p.name, p.username) })),
        links: confirmed(page?.posts).map(postLink),
      } };
    }
    if (route.kind === "profile") {
      const profile = await api<Profile>(origin, `/public/profiles/${route.slug}`);
      if (!profile) return { status: 404 };
      const path = publicProfilePath(profile.id, profile.canonicalHandle);
      if (path !== route.path) {
        const target = route.card ? `/share-card${path}.png` : safeShareReturnPath(`${path}?${search}`) ?? path;
        return { status: 302, path: target };
      }
      const [exclusive, latest] = await Promise.all([
        api<{ posts: Post[] }>(origin, `/posts?view=exclusive&authorId=${profile.id}&limit=12`),
        route.card ? null : api<{ posts: Post[] }>(origin, `/posts?authorId=${profile.id}&limit=12`),
      ]);
      const posts = confirmed(exclusive?.posts).filter(p => p.isPaid && p.authorId === profile.id);
      const teaser = posts.find(p => p.teaserText || p.teaserImageUrl);
      const name = nameOf(profile.name, profile.username);
      return { status: 200, preview: {
        title: `${name} on MoFeet`, label: "CREATOR PROFILE", name, handle: text(profile.username, 32),
        description: text(profile.subscriptionDescription || teaser?.teaserText) ||
          `Explore ${name}’s public profile and exclusive drops on MoFeet.`,
        avatar: safePreviewImage(profile.avatarUrl), illustration: safePreviewImage(teaser?.teaserImageUrl),
        subscribers: count(profile.activeSubscriberCount),
        totalPosts: count(profile.postCount),
        likes: count(profile.totalLikes),
        bio: text(profile.bio, 500),
        notes: text(teaser?.teaserText, 280),
        links: confirmed(latest?.posts).filter(p => p.authorId === profile.id).map(postLink),
      } };
    }
    const post = await api<Post>(origin, `/posts/${route.slug}`);
    if (!post || !post.publicationConfirmed) return { status: 404 };
    if (route.slug !== String(post.id)) return { status: 302, path: route.card ? `/share-card/post/${post.id}.png` :
      safeShareReturnPath(`/post/${post.id}?${search}`) ?? `/post/${post.id}` };
    const name = nameOf(post.authorName, post.authorUsername);
    if (route.creator && route.creator.toLowerCase() !== post.authorUsername?.toLowerCase()) {
      return { status: 302, path: `/post/${post.id}` };
    }
    const creator = post.isPaid ? await api<Profile>(origin, `/public/profiles/${post.authorId}`) : null;
    const price = creator?.subscriptionPrice;
    const comments = !post.isPaid && !route.card ?
      await api<PublicComment[]>(origin, `/posts/${post.id}/comments`) : null;
    return { status: 200, preview: {
      title: `${post.isPaid ? "Exclusive drop" : "Post"} by ${name} | MoFeet`,
      description: (post.isPaid ? text(post.teaserText) : text(post.content)) ||
        (post.isPaid ? "Subscribe to the creator to unlock this drop." : "View this public post and its replies on MoFeet."),
      label: post.isPaid ? "EXCLUSIVE DROP" : "PUBLIC POST", locked: post.isPaid, name, handle: text(post.authorUsername, 32),
      avatar: safePreviewImage(post.authorAvatarUrl),
      // Social images use approved teasers only; never the exclusive original.
      illustration: safePreviewImage(post.isPaid ? post.teaserImageUrl : post.imageUrl),
      price: post.isPaid ? typeof price === "number" && Number.isFinite(price) && price > 0
        ? `${price} MON / month` : "See subscription price" : undefined,
      profilePath: publicProfilePath(post.authorId),
      notes: post.isPaid ? undefined : text(post.content, 10_000),
      likes: count(post.likeCount),
      replyCount: comments?.length,
      replies: comments?.slice(0, 12).map(comment => ({
        author: nameOf(comment.authorName, comment.authorUsername), content: text(comment.content, 1000),
      })),
    } };
  } catch { return { status: 503 }; }
}

export function renderShareHtml(shell: string, route: ShareRoute, result: Exclude<LoadResult, { status: 302 }>) {
  const preview = result.status === 200 ? result.preview : null;
  const errorTitle = result.status === 404 ? "Page not found" : "Preview temporarily unavailable";
  const html = applySeoHead(shell, route.path, {
    indexable: !!preview && !preview.locked,
    canonical: !!preview,
    preview: preview ? {
      title: preview.title, description: preview.description,
      image: route.kind === "feed" ? undefined : canonicalUrl(route.kind === "post"
        ? `/share-card/post/${route.slug}.png` : `/share-card${route.path}.png`),
      imageAlt: `${preview.name} on MoFeet`,
    } : { title: `${errorTitle} | MoFeet`, description: "Browse creators and public posts on MoFeet." },
  });
  const e = escapeHtml;
  const body = preview ? `<main style="max-width:52rem;margin:2rem auto;padding:1rem;font:1rem system-ui">
    <nav><a href="/">MoFeet</a> · <a href="/feed">Discover</a></nav>
    <p>${e(preview.label)}</p><h1>${e(preview.title)}</h1>
    ${preview.avatar ? `<img width="72" height="72" src="${e(preview.avatar)}" alt="Public profile picture">` : ""}
    ${preview.handle ? `<p>@${e(preview.handle)}</p>` : ""}
    ${preview.subscribers === undefined ? "" : `<p>${preview.subscribers} active ${preview.subscribers === 1 ? "subscriber" : "subscribers"}</p>`}
    ${preview.bio ? `<p>${e(preview.bio)}</p>` : ""}
    <p style="overflow-wrap:anywhere">${e(preview.notes || preview.description)}</p>
    ${preview.notes && preview.notes !== preview.description ? `<p>${e(preview.description)}</p>` : ""}
    ${preview.illustration ? `<img style="max-width:100%;max-height:32rem" src="${e(preview.illustration)}" alt="${preview.locked || route.kind === "profile" ? "Public teaser" : "Public post image"}">` : ""}
    ${preview.locked ? "<p>Subscribe to unlock the full post.</p>" : ""}
    ${preview.profilePath ? `<a href="${e(preview.profilePath)}">View creator profile</a>` : ""}
    ${preview.totalPosts === undefined ? "" : `<p>${preview.totalPosts} published ${preview.totalPosts === 1 ? "post" : "posts"}</p>`}
    ${preview.likes === undefined ? "" : `<p>${preview.likes} recorded ${preview.likes === 1 ? "like" : "likes"}</p>`}
    ${preview.replyCount === undefined ? "" : `<h2>${preview.replyCount} ${preview.replyCount === 1 ? "reply" : "replies"}</h2>
      ${preview.replies?.map(reply => `<p><strong>${e(reply.author)}</strong> ${e(reply.content)}</p>`).join("") ?? ""}`}
    ${preview.featured ? `<h2>Featured Creators</h2>${preview.featured.length ?
      `<ul>${preview.featured.map(link => `<li><a href="${e(link.path)}">${e(link.text)}</a></li>`).join("")}</ul>` :
      "<p>No creators with published exclusive drops yet.</p>"}` : ""}
    ${preview.links?.length ? `<h2>${route.kind === "feed" ? "Recent posts" : "Latest posts and drops"}</h2><ul>${preview.links.map(link => `<li><a href="${e(link.path)}">${e(link.text)}</a></li>`).join("")}</ul>` : ""}
  </main>` : `<main><h1>${errorTitle}</h1><p><a href="/feed">Browse MoFeet</a></p></main>`;
  return html.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
}

export type SharePreview = Preview;
