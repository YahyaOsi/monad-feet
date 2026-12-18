import { renderToString } from "react-dom/server";
import { Router } from "wouter";
import { ThemeProvider } from "./context/ThemeContext";
import Landing from "./pages/landing";
import Docs from "./pages/docs";
import Roadmap from "./pages/roadmap";
import Creators from "./pages/creators";
import ChogAccess from "./pages/chog-access";
import { PUBLIC_PAGE_PATHS, PUBLIC_SEO, SITE_ORIGIN, type PublicPagePath } from "./lib/seo";
import { applySeoHead } from "./lib/seoHtml";

const COMPONENTS = { "/": Landing, "/docs": Docs, "/roadmap": Roadmap, "/creators": Creators, "/chog": ChogAccess };
export { PUBLIC_PAGE_PATHS, PUBLIC_SEO, SITE_ORIGIN, applySeoHead };
export { buildProjectIndex, buildFullProjectGuide } from "./lib/projectKnowledge";

/** Actual public React pages, without any wallet, session or database provider. */
export function renderPublicPage(path: PublicPagePath) {
  const Page = COMPONENTS[path];
  return renderToString(<ThemeProvider><Router ssrPath={path}><Page /></Router></ThemeProvider>);
}
