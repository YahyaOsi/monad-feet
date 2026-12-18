import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { createServer } from "vite";
import { buildRobots, buildSitemap } from "../src/lib/discovery.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = resolve(root, "dist/public");
const shell = await readFile(resolve(output, "index.html"), "utf8");
// A production-mode SSR loader must never overwrite the running development
// server's optimized dependency cache, which would break subsequent navigation.
const cacheDir = await mkdtemp(resolve(tmpdir(), "monad-feet-prerender-"));
const server = await createServer({
  configFile: resolve(root, "vite.config.ts"), mode: "production",
  cacheDir, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom",
});
try {
  const { PUBLIC_PAGE_PATHS, applySeoHead, renderPublicPage, buildProjectIndex, buildFullProjectGuide } =
    await server.ssrLoadModule("/src/prerender.tsx");
  const save = async (path, html) => {
    const target = resolve(output, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, html);
  };
  // Shared public posts/profiles may be rendered by Google after fetching their
  // guest-safe API data. Never emit an initial noindex that prevents that render.
  await save("spa.html", applySeoHead(shell, "/shared", { indexable: true, canonical: false }));
  await save("private.html", applySeoHead(shell, "/app", { indexable: false, canonical: false }));
  await save("app/index.html", applySeoHead(shell, "/app", { indexable: false }));
  await save("llms.txt", buildProjectIndex());
  await save("llms-full.txt", buildFullProjectGuide());
  for (const path of PUBLIC_PAGE_PATHS) {
    const body = renderPublicPage(path);
    if (!body.includes("<h1") || !body.includes('href="/app"')) throw new Error(`Incomplete pre-render: ${path}`);
    const html = applySeoHead(shell, path).replace('<div id="root"></div>', () =>
      `<div id="root" data-prerendered="${path}">${body}</div>`);
    if (!html.includes("data-prerendered=")) throw new Error(`HTML root marker missing: ${path}`);
    await save(path === "/" ? "index.html" : `${path.slice(1)}/index.html`, html);
    console.log(`Pre-rendered ${path}`);
  }
  await save("sitemap.xml", buildSitemap());
  await save("robots.txt", buildRobots());
} finally {
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
