import { publicProfileHandle, publicProfileId } from "../../../../lib/db/src/publicProfilePath.ts";

/** The verified published domain, not the private workspace preview. */
export const SITE_ORIGIN = "https://mofeet.app";
export const SOCIAL_IMAGE = `${SITE_ORIGIN}/social-card.png`;
export const PUBLIC_SEO = {
  "/": {
    title: "MoFeet | Exclusive Content for Crypto Creators",
    description: "MoFeet is where creators share what doesn’t go on the timeline. Share exclusive posts and photos with subscribers or support the creators you follow.",
  },
  "/creators": {
    title: "Publish Exclusive Content for Subscribers | MoFeet",
    description: "Become a creator from day one on MoFeet. Share exclusive posts and photos, set a monthly price in MON and receive support from subscribers.",
  },
  "/chog": {
    title: "CHOG Genesis NFT Access on Monad | MoFeet",
    description: "Hold a CHOG Genesis NFT? Learn how verified holders join MoFeet without an invite, connect a Monad wallet, and receive the ChogNFT holder badge.",
  },
  "/docs": {
    title: "MoFeet Docs | MON Subscriptions, CHOG and MFEET",
    description: "The official MoFeet Mainnet guide: creator MON subscriptions, activity points, CHOG Genesis access, invite codes, signing in with a wallet and upcoming NFT plans.",
  },
  "/roadmap": {
    title: "MoFeet Roadmap | MFEET Plans and Community Updates",
    description: "Explore the MoFeet roadmap, live creator subscriptions, CHOG NFT access, and planned MFEET ecosystem updates. Future milestones are plans, not promises.",
  },
} as const;

export type PublicPagePath = keyof typeof PUBLIC_SEO;
export const PUBLIC_PAGE_PATHS = Object.keys(PUBLIC_SEO) as PublicPagePath[];
export const APP_SEO = {
  title: "Sign In or Join MoFeet | Monad Wallet Login",
  description: "Connect your wallet to sign in to MoFeet or create your profile. Join with an invite code or verified CHOG Genesis NFT and explore the creator community.",
};

export function normalizeSeoPath(path: string): string {
  const pathname = path.split(/[?#]/, 1)[0] || "/";
  return pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
}

export function isPublicPage(path: string): path is PublicPagePath {
  return Object.hasOwn(PUBLIC_SEO, path);
}

export function isPublicShare(path: string): boolean {
  if (path === "/feed") return true;
  const creatorPost = path.match(/^\/([^/]+)\/([1-9]\d*)$/);
  if (creatorPost && publicProfileHandle(creatorPost[1]) && publicProfileId(creatorPost[2])) return true;
  const match = path.match(/^\/(post|profile)\/([^/]+)$/);
  if (!match) return false;
  const id = publicProfileId(match[2]);
  return match[1] === "post" ? id !== null && String(id) === match[2] :
    id !== null || publicProfileHandle(match[2]) !== null;
}

export function canonicalUrl(path: string): string {
  const clean = normalizeSeoPath(path);
  // Do not accept schemes or protocol-relative paths from navigation input.
  return `${SITE_ORIGIN}${clean.startsWith("/") && !clean.startsWith("//") ? clean : "/"}`;
}
