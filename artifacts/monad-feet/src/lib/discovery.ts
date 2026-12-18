import { isPublicPage, isPublicShare, PUBLIC_PAGE_PATHS, SITE_ORIGIN } from "./seo.ts";

// Search/answer retrieval is distinct from permission to train a model.
// These preferences supplement authentication; they never authorize access.
export const PUBLIC_CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";
export const SITEMAP_PATHS = [...PUBLIC_PAGE_PATHS, "/feed"];
export const DYNAMIC_SITEMAP = "/sitemaps/public.xml";
export const SITEMAP_PAGE_SIZE = 500;
export const SITEMAP_MAX_PAGES = 100;

export function sitemapRoute(path: string) {
  if (path === DYNAMIC_SITEMAP) return { kind: "index" as const, page: 1 };
  const match = path.match(/^\/sitemaps\/(profiles|posts)-([1-9]\d{0,2})\.xml$/);
  if (!match || Number(match[2]) > SITEMAP_MAX_PAGES) return null;
  return { kind: match[1] as "profiles" | "posts", page: Number(match[2]) };
}

export function publicDiscoveryPath(path: string): boolean {
  return isPublicPage(path) || isPublicShare(path) ||
    ["/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt"].includes(path) || !!sitemapRoute(path);
}

export function buildRobots() {
  return `# Public search and AI answer retrieval are welcome.
# OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User and
# PerplexityBot use the general public crawling rules below.
# Robots directives are preferences, not access controls.
User-agent: *
Content-Signal: ${PUBLIC_CONTENT_SIGNAL}
Allow: /

# Dedicated model-training crawlers are separate from search crawlers.
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: Applebot-Extended
Disallow: /

Sitemap: ${SITE_ORIGIN}/sitemap.xml
Sitemap: ${SITE_ORIGIN}${DYNAMIC_SITEMAP}
`;
}

export function buildSitemap() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${SITEMAP_PATHS.map(path => `  <url><loc>${SITE_ORIGIN}${path}</loc></url>`).join("\n")}
</urlset>
`;
}
