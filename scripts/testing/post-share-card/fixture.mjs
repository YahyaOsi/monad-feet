// Isolated post-share fixture: bundles the real PostPublishShareModal and real postShare.ts
// with esbuild (from the api-server workspace, as scripts/testing/post-share-controls.test.mjs
// does) and serves them from an in-process 127.0.0.1 server. Nothing is written to disk, and
// there is no API, database, wallet, or sign-in. Only UserContext and use-toast
// are substituted. The real canvas produces the PNG; no card GET is needed.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = fileURLToPath(new URL("../../../artifacts/monad-feet/", import.meta.url));
const { build } = createRequire(new URL("../../../artifacts/api-server/package.json", import.meta.url))("esbuild");
const appCssUrl = process.env.APP_CSS_URL ?? "http://localhost:80/src/index.css?direct";

async function bundle() {
  const mocks = {
    "@/context/UserContext": join(here, "mocks/user-context.ts"),
    "@/hooks/use-toast": join(here, "mocks/use-toast.tsx"),
  };
  const result = await build({
    entryPoints: [join(here, "harness.tsx")],
    bundle: true, write: false, format: "esm", platform: "browser", target: "es2022", jsx: "automatic",
    outdir: join(here, "out"), nodePaths: [join(web, "node_modules")],
    define: { "import.meta.env.BASE_URL": '"/"', "process.env.NODE_ENV": '"development"' },
    loader: { ".css": "css" },
    plugins: [{ name: "post-share-fixture", setup(b) {
      b.onResolve({ filter: /^@\/(context\/UserContext|hooks\/use-toast)$/ }, args => ({ path: mocks[args.path] }));
      b.onResolve({ filter: /^@\// }, args => b.resolve(web + "src/" + args.path.slice(2), { kind: args.kind, resolveDir: web }));
    } }],
  });
  const js = result.outputFiles.find(f => f.path.endsWith(".js"))?.text ?? "";
  const css = result.outputFiles.find(f => f.path.endsWith(".css"))?.text ?? "";
  if (!js.length) throw new Error("fixture bundle produced no JavaScript");
  return { js, css };
}

/** Builds the fixture HTML/JS/CSS in memory. Pure except for reading the app stylesheet. */
export async function buildFixtureAssets() {
  const appCss = await fetch(appCssUrl).then(r => {
    if (!r.ok) throw new Error(`app stylesheet ${appCssUrl} returned ${r.status}; start the web preview first`);
    return r.text();
  });
  const { js, css } = await bundle();
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">` +
    `<title>MoFeet post-share fixture</title><link rel="stylesheet" href="/fixture.css"></head>` +
    `<body class="bg-background text-foreground"><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`;
  return { html, js, css: `${appCss}\n${css}` };
}

/** Starts the fixture server. Returns { origin, close }. Caller must close it. */
export async function startPostShareFixture({ port = 0 } = {}) {
  const { html, js, css } = await buildFixtureAssets();
  const routes = {
    "/": ["text/html; charset=utf-8", html],
    "/fixture.css": ["text/css; charset=utf-8", css],
    "/fixture.js": ["text/javascript; charset=utf-8", js],
  };
  const server = createServer((req, res) => {
    const route = routes[new URL(req.url ?? "/", "http://fixture.invalid").pathname];
    if (!route || req.method !== "GET") { res.writeHead(404, { "cache-control": "no-store" }); res.end(); return; }
    res.writeHead(200, { "content-type": route[0], "cache-control": "no-store" });
    res.end(route[1]);
  });
  await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, close: () => new Promise(resolve => server.close(resolve)) };
}
