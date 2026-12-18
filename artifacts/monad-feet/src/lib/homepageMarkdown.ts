import { HOMEPAGE_CONTENT } from "../content/homepageContent.ts";
import { TREATMENTS } from "../content/publicContent.ts";
import { SITE_ORIGIN } from "./seo.ts";

/** No request, session, API or user data enters this public representation. */
export function buildHomepageMarkdown(): string {
  const home = HOMEPAGE_CONTENT;
  return `# MoFeet

${home.tagline}

${home.welcome}

${home.network}

[${home.browse}](${SITE_ORIGIN}/feed)

## Where creators and community connect

${home.features.map(feature => `### ${feature.title}\n\n${feature.desc}`).join("\n\n")}

## The foot spa

${home.spa}

${TREATMENTS.map(treatment => `- **${treatment.name}**: ${treatment.price} per purchase. Up to ${treatment.total} points per day. ${treatment.invite}.`).join("\n")}

## Joining MoFeet

Reading public pages does not require a wallet. Joining and member actions require wallet sign-in and verified admission. An unused invite code or verified CHOG Genesis NFT ownership is required to join. MoFeet NFT access is not available yet; its mint is coming soon.

Public browsing never grants access to subscriber-only originals, private messages or member settings.

## Official links

- [Homepage](${SITE_ORIGIN}/)
- [Become a creator](${SITE_ORIGIN}/creators)
- [Open app or sign in](${SITE_ORIGIN}/app)
- [Documentation and project facts](${SITE_ORIGIN}/docs)
- [CHOG Genesis access](${SITE_ORIGIN}/chog)
- [Roadmap](${SITE_ORIGIN}/roadmap)
- [AI-readable project guide](${SITE_ORIGIN}/llms.txt)
- [Complete public guide](${SITE_ORIGIN}/llms-full.txt)
`;
}

/**
 * Explicit Markdown must outrank HTML; ties and malformed/oversized input use
 * HTML. The most specific matching media range determines each quality.
 * Wildcards alone never opt a normal browser into Markdown.
 */
export function prefersHomepageMarkdown(accept: string | undefined): boolean {
  if (!accept || accept.length > 8192) return false;
  const parts = accept.split(",");
  if (parts.length > 64) return false;
  let malformed = false;
  const ranges = parts.map(part => {
    const [rawType, ...parameters] = part.trim().toLowerCase().split(";");
    const type = rawType.trim();
    let q = 1;
    let afterQuality = false;
    let compatible = true;
    for (const parameter of parameters) {
      const [key, ...values] = parameter.trim().split("=");
      const value = values.join("=").trim();
      if (key.trim() === "q") {
        if (afterQuality || !/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(value)) malformed = true;
        q = Number(value);
        afterQuality = true;
      } else if (!afterQuality && !(key.trim() === "charset" && /^(?:"utf-8"|utf-8)$/.test(value))) {
        compatible = false;
      }
    }
    return { type, q, compatible, specificity: type === "*/*" ? 0 : type === "text/*" ? 1 : 2 };
  }).filter(range => range.compatible);
  if (malformed) return false;
  const quality = (type: string) => {
    const matching = ranges.filter(range => range.type === type || range.type === "text/*" || range.type === "*/*");
    const specificity = Math.max(-1, ...matching.map(range => range.specificity));
    return Math.max(0, ...matching.filter(range => range.specificity === specificity).map(range => range.q));
  };
  return ranges.some(range => range.type === "text/markdown" && range.q > 0) &&
    quality("text/markdown") > quality("text/html");
}
