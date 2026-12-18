import { useEffect } from "react";
import { canonicalUrl, isPublicPage, isPublicShare, normalizeSeoPath } from "@/lib/seo";

function setMeta(attribute: "name" | "property", key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

function setCanonical(href: string) {
  let element = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!element) {
    element = document.createElement("link");
    element.rel = "canonical";
    document.head.appendChild(element);
  }
  element.href = href;
}

export function useRouteMetadata(path: string) {
  useEffect(() => {
    const pathname = normalizeSeoPath(path);
    const canonical = canonicalUrl(pathname);

    setCanonical(canonical);
    setMeta("property", "og:url", canonical);
    // The content page owns the paid/not-found decision for share routes.
    // A parent effect must never override its child's noindex decision.
    if (!isPublicShare(pathname)) {
      setMeta("name", "robots", isPublicPage(pathname) ? "index, follow, max-image-preview:large, max-snippet:-1" : "noindex, follow");
    }
  }, [path]);
}

export function usePageMetadata(title: string, description: string, indexable = true) {
  useEffect(() => {
    const path = normalizeSeoPath(window.location.pathname.replace(import.meta.env.BASE_URL.replace(/\/$/, ""), ""));
    const allowIndex = indexable && (isPublicPage(path) || isPublicShare(path));
    document.title = title;
    setMeta("name", "description", description);
    setMeta("property", "og:title", title);
    setMeta("property", "og:description", description);
    setMeta("property", "og:type", "website");
    setMeta("name", "twitter:title", title);
    setMeta("name", "twitter:description", description);
    setMeta("name", "robots", allowIndex ? "index, follow, max-image-preview:large, max-snippet:-1" : "noindex, follow");
  }, [title, description, indexable]);
}