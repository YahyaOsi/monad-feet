import express from "express";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PUBLIC_PAGE_PATHS, normalizeSeoPath } from "../src/lib/seo.ts";
import { serveShareRequest } from "../src/lib/shareHttp.ts";
import { domainRedirect } from "../src/lib/domainRedirect.ts";
import { publicDiscoveryPath, PUBLIC_CONTENT_SIGNAL } from "../src/lib/discovery.ts";
import { serveHomepageRequest } from "../src/lib/homepageHttp.ts";
import { createSitemapHandler } from "../src/lib/sitemapHttp.ts";

const root = fileURLToPath(new URL("../dist/public/", import.meta.url));
const shell = await readFile(join(root, "private.html"), "utf8");
const base = (process.env.BASE_PATH ?? "/").replace(/\/$/, "");
const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1) throw new Error("PORT is required");
const app = express();
const sitemap = createSitemapHandler();
app.disable("x-powered-by");
app.use((req, res, next) => {
  if ((!base || req.path.startsWith(`${base}/`)) && ["GET", "HEAD"].includes(req.method) &&
      publicDiscoveryPath(normalizeSeoPath(req.path.slice(base.length)))) {
    res.setHeader("Content-Signal", PUBLIC_CONTENT_SIGNAL);
  }
  next();
});
app.use((req, res, next) => {
  const target = domainRedirect(req.headers.host, req.method, req.originalUrl);
  if (!target) { next(); return; }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.redirect(301, target);
});
app.use(async (req, res, next) => {
  if (!await sitemap(req, res, { base, apiOrigin: "http://127.0.0.1:8080" })) next();
});
app.use(async (req, res, next) => {
  if (serveHomepageRequest(req, res, base)) return;
  if (!await serveShareRequest(req, res, {
    // Replit's application router starts both declared services together.
    // Keep crawler reads on loopback; never derive this origin from Host.
    base, apiOrigin: "http://127.0.0.1:8080", shell: async () => shell,
  })) next();
});
app.use(base || "/", express.static(root, { redirect: false, index: false }));
app.use((req, res) => {
  if (!["GET", "HEAD"].includes(req.method) || (base && !req.path.startsWith(`${base}/`))) {
    res.sendStatus(404); return;
  }
  const path = normalizeSeoPath(req.path.slice(base.length));
  if (path === "/app" || PUBLIC_PAGE_PATHS.includes(path)) res.sendFile(join(root, path.slice(1), "index.html"));
  else if (req.accepts("html") && !path.split("/").at(-1)?.includes(".")) {
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(shell);
  } else res.sendStatus(404);
});
app.use((_error, _req, res, next) => {
  if (res.headersSent) { next(_error); return; }
  res.setHeader("Cache-Control", "no-store");
  res.status(503).type("text").send("MoFeet is temporarily unavailable. Try again shortly.");
});
app.listen(port, "0.0.0.0", () => console.log(`MoFeet web server ready on port ${port}`));
