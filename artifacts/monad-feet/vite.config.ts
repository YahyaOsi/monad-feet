import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { applySeoHead } from "./src/lib/seoHtml";
import { normalizeSeoPath } from "./src/lib/seo";
import { buildProjectIndex, buildFullProjectGuide } from "./src/lib/projectKnowledge";
import { readFile } from "node:fs/promises";
import { serveShareRequest } from "./src/lib/shareHttp";
import { createSitemapHandler } from "./src/lib/sitemapHttp";
import { buildRobots, buildSitemap, publicDiscoveryPath, PUBLIC_CONTENT_SIGNAL } from "./src/lib/discovery";
import { isHomepageRequest, serveHomepageRequest } from "./src/lib/homepageHttp";

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    "BASE_PATH environment variable is required but was not provided.",
  );
}

// Explicit opt-in for a plain local checkout. Managed routing stays unchanged.
const localApiOrigin = process.env.LOCAL_API_ORIGIN;
if (localApiOrigin) {
  const target = new URL(localApiOrigin);
  if (target.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
      target.origin !== localApiOrigin) {
    throw new Error("LOCAL_API_ORIGIN must be a plain HTTP loopback origin");
  }
}

export default defineConfig({
  base: basePath,
  plugins: [
    {
      name: "public-route-seo",
      configureServer(server) {
        const sitemap = createSitemapHandler();
        server.middlewares.use((req, res, next) => {
          void sitemap(req, res, { base: basePath, apiOrigin: localApiOrigin ?? "http://127.0.0.1:8080" })
            .then(handled => { if (!handled) next(); }, next);
        });
        server.middlewares.use((request, response, next) => {
          if (serveHomepageRequest(request, response, basePath)) return;
          if (!isHomepageRequest(request, basePath)) return next();
          // Vite's SPA fallback rejects non-HTML Accept values. Explicitly
          // serve the normal transformed homepage so negotiation agrees with
          // production even for excluded Markdown or unsupported formats.
          void readFile(path.resolve(import.meta.dirname, "index.html"), "utf8")
            .then(html => server.transformIndexHtml(basePath, html))
            .then(html => {
              response.setHeader("Content-Type", "text/html; charset=utf-8");
              response.setHeader("Cache-Control", "no-cache");
              response.end(request.method === "HEAD" ? undefined : html);
            }, next);
        });
        server.middlewares.use((request, response, next) => {
          const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
          const prefix = basePath.replace(/\/$/, "");
          if (prefix && !pathname.startsWith(`${prefix}/`)) return next();
          const route = normalizeSeoPath(pathname.slice(prefix.length));
          if (!["GET", "HEAD"].includes(request.method ?? "")) return next();
          if (publicDiscoveryPath(route)) response.setHeader("Content-Signal", PUBLIC_CONTENT_SIGNAL);
          if (!["/robots.txt", "/sitemap.xml"].includes(route)) return next();
          response.setHeader("Content-Type", route === "/robots.txt" ? "text/plain; charset=utf-8" : "application/xml; charset=utf-8");
          response.setHeader("X-Content-Type-Options", "nosniff");
          response.end(request.method === "HEAD" ? undefined : route === "/robots.txt" ? buildRobots() : buildSitemap());
        });
        if (!server.config.server.middlewareMode) {
          server.middlewares.use((request, response, next) => {
            void serveShareRequest(request, response, {
              base: basePath,
              apiOrigin: localApiOrigin ?? "http://127.0.0.1:8080",
              shell: async (route) => server.transformIndexHtml(route,
                await readFile(path.resolve(import.meta.dirname, "index.html"), "utf8")),
            }).then(handled => { if (!handled) next(); }, next);
          });
        }
        server.middlewares.use((request, response, next) => {
          const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
          const prefix = basePath.replace(/\/$/, "");
          const route = prefix && pathname.startsWith(`${prefix}/`) ? pathname.slice(prefix.length) : pathname;
          if (!["GET", "HEAD"].includes(request.method ?? "") || !["/llms.txt", "/llms-full.txt"].includes(route)) return next();
          const body = route === "/llms.txt" ? buildProjectIndex() : buildFullProjectGuide();
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.setHeader("X-Content-Type-Options", "nosniff");
          response.setHeader("Cache-Control", "public, max-age=300");
          response.end(request.method === "HEAD" ? undefined : body);
        });
      },
      transformIndexHtml(html, context) {
        return applySeoHead(html, normalizeSeoPath(context.path === "/index.html" ? "/" : context.path));
      },
    },
    react(),
    tailwindcss(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-runtime-error-modal").then((m) => m.default()),
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    proxy: localApiOrigin ? {
      "/api": { target: localApiOrigin, ws: true, changeOrigin: false },
    } : undefined,
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
