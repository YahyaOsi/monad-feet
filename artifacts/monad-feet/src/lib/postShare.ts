import { canonicalUrl } from "./seo";
import { publicProfileHandle } from "../../../../lib/db/src/publicProfilePath";

export type PublishedSharePost = {
  id: number;
  publicationConfirmed: boolean;
  authorId: number;
  authorUsername?: string | null;
  authorName?: string | null;
  isPaid: boolean;
  content?: string;
  teaserText?: string | null;
};

export const POST_PUBLISHED_EVENT = "mf-post-published";

export function creatorPostPath(postId: number, username?: string | null) {
  const handle = publicProfileHandle(username?.trim() ?? "");
  return handle ? `/${handle}/${postId}` : `/post/${postId}`;
}

export function postShareAssets(post: PublishedSharePost) {
  // The owner response contains exclusive content. Never copy it into a teaser.
  const teaser = (post.isPaid ? post.teaserText : post.content) ?? "";
  const clean = teaser.replace(/https?:\/\/\S+|[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const hook = Array.from(clean).slice(0, 165).join("") ||
    (post.isPaid ? "A new exclusive drop is live on MoFeet." : "My new post is live on MoFeet.");
  const cta = post.isPaid ? "Subscribe to unlock on MoFeet." : "Read it on MoFeet.";
  const url = canonicalUrl(creatorPostPath(post.id, post.authorUsername));
  const text = `${hook}\n\n${cta}`;
  return { hook, cta, text, url, copy: `${text}\n${url}`,
    cardUrl: canonicalUrl(`/share-card/post/${post.id}.png`),
    intentUrl: `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}` };
}

export function announcePublishedPost(post: PublishedSharePost) {
  if (!post.publicationConfirmed || !Number.isSafeInteger(post.id) || post.id < 1) return;
  // Strip all private body fields from the event even in the creator's browser.
  const safe: PublishedSharePost = { id: post.id, publicationConfirmed: true, authorId: post.authorId,
    authorUsername: post.authorUsername, authorName: post.authorName, isPaid: post.isPaid,
    teaserText: post.teaserText, content: post.isPaid ? undefined : post.content };
  window.dispatchEvent(new CustomEvent(POST_PUBLISHED_EVENT, { detail: safe }));
}
