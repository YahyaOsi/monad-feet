import { APP_SEO, canonicalUrl, isPublicPage, PUBLIC_SEO, SITE_ORIGIN, SOCIAL_IMAGE } from "./seo.ts";
import { DOC_SECTIONS } from "../content/publicContent.ts";

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]!));

export function renderSeoHead(path: string, options: { indexable?: boolean; canonical?: boolean;
  preview?: { title: string; description: string; image?: string; imageAlt?: string } } = {}) {
  const page = options.preview ?? (isPublicPage(path) ? PUBLIC_SEO[path] : path === "/app" ? APP_SEO : {
    title: "MoFeet | Exclusive Content for Crypto Creators",
    description: "Discover public creator profiles and previews, and support the creators you follow with a subscription.",
  });
  const image = options.preview?.image ?? SOCIAL_IMAGE;
  const url = canonicalUrl(path);
  const indexable = options.indexable ?? isPublicPage(path);
  const graph = [
    { "@type": "Organization", "@id": `${SITE_ORIGIN}/#organization`, name: "MoFeet",
      alternateName: "Monad Feet", description: PUBLIC_SEO["/"].description,
      url: `${SITE_ORIGIN}/`, logo: `${SITE_ORIGIN}/brand-icon.png`,
      sameAs: ["https://x.com/mofeetapp", "https://t.me/MonadFeet"] },
    { "@type": "WebSite", "@id": `${SITE_ORIGIN}/#website`, name: "MoFeet", alternateName: "Monad Feet",
      url: `${SITE_ORIGIN}/`, inLanguage: "en", publisher: { "@id": `${SITE_ORIGIN}/#organization` } },
    ...(path === "/" ? [{
      "@type": "WebApplication", "@id": `${SITE_ORIGIN}/#app`, name: "MoFeet", alternateName: "Monad Feet",
      url: `${SITE_ORIGIN}/app`, applicationCategory: "SocialNetworkingApplication", operatingSystem: "Web",
      browserRequirements: "JavaScript for interactive features; a compatible Web3 wallet for member actions. Public browsing does not require a wallet.",
      description: PUBLIC_SEO["/"].description,
      featureList: ["Live on Monad Mainnet (chain ID 143), not testnet", "Creator profiles from day one",
        "Creator subscriptions paid in MON for 30 days", "Public photos and exclusive photos for subscribers",
        "CHOG Genesis NFT admission or invite codes from @mofeetapp", "Daily activity points, streaks and leaderboards",
        "Nested replies, messages, notifications and weekly stats"],
      publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    }] : []),
    ...(path === "/docs" ? [{
      "@type": "FAQPage", "@id": `${SITE_ORIGIN}/docs#faq`,
      isPartOf: { "@id": `${url}#webpage` },
      mainEntity: DOC_SECTIONS.find(section => section.id === "faq")!.items!.map(item => ({
        "@type": "Question", name: item.t, acceptedAnswer: { "@type": "Answer", text: item.d },
      })),
    }] : []),
    ...(isPublicPage(path) ? [{ "@type": "WebPage", "@id": `${url}#webpage`, url, name: page.title,
      description: page.description, isPartOf: { "@id": `${SITE_ORIGIN}/#website` }, inLanguage: "en",
      primaryImageOfPage: { "@type": "ImageObject", url: SOCIAL_IMAGE } }] : []),
  ];
  const schema = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  const meta = (attr: "name" | "property", key: string, value: string) =>
    `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  return [
    `<title>${escapeHtml(page.title)}</title>`,
    meta("name", "description", page.description),
    meta("name", "robots", indexable ? "index, follow, max-image-preview:large, max-snippet:-1" : "noindex, follow"),
    ...(options.canonical === false ? [] : [`<link rel="canonical" href="${escapeHtml(url)}" />`]),
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", "MoFeet"),
    meta("property", "og:locale", "en_US"),
    meta("property", "og:title", page.title),
    meta("property", "og:description", page.description),
    ...(options.canonical === false ? [] : [meta("property", "og:url", url)]),
    meta("property", "og:image", image),
    meta("property", "og:image:width", "1200"),
    meta("property", "og:image:height", "630"),
    meta("property", "og:image:alt", options.preview?.imageAlt ?? "MoFeet. For what doesn’t go on the timeline."),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:site", "@mofeetapp"),
    meta("name", "twitter:title", page.title),
    meta("name", "twitter:description", page.description),
    meta("name", "twitter:image", image),
    meta("name", "twitter:image:alt", options.preview?.imageAlt ?? "MoFeet."),
    `<link rel="alternate" type="text/plain" href="${SITE_ORIGIN}/llms-full.txt" title="Complete MoFeet project guide" />`,
    `<script type="application/ld+json">${schema}</script>`,
  ].join("\n    ");
}

export function applySeoHead(html: string, path: string, options?: Parameters<typeof renderSeoHead>[1]) {
  if (!html.includes("<!-- seo:start -->") || !html.includes("<!-- seo:end -->")) {
    throw new Error("Missing managed SEO markers in HTML shell");
  }
  return html.replace(/<!-- seo:start -->[\s\S]*?<!-- seo:end -->/,
    () => `<!-- seo:start -->\n    ${renderSeoHead(path, options)}\n    <!-- seo:end -->`);
}
