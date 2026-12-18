#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const SIGNAL = "search=yes, ai-input=yes, ai-train=no";
const MAX_TARGETS = 3;
const MAX_REQUESTS_PER_TARGET = 48;
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 1_048_576;
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_SITEMAP_CHILD_CHECKS = 4;
const MAX_SHARE_SAMPLES_PER_KIND = 2;
const PUBLIC_FEED_VIEWS = [
  { label: "guest feed latest", path: "/feed" },
  { label: "guest feed exclusive", path: "/feed?view=exclusive" },
];
const PRIVATE_PATHS = ["/settings", "/messages", "/mint", "/app", "/wallet", "/private-feed", "/notifications"];

function fail(message) {
  throw new Error(message);
}

function requireCondition(condition, message) {
  if (!condition) fail(message);
}

export function parseTargetUrls(args) {
  if (args.includes("--help") || args.includes("-h")) return { help: true, urls: [] };
  const urls = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let raw;
    if (arg === "--url") {
      raw = args[++i];
      if (!raw || raw.startsWith("--")) fail("Each --url must be followed by a deployment URL.");
    } else if (arg.startsWith("--url=")) {
      raw = arg.slice("--url=".length);
      if (!raw) fail("Each --url must include a deployment URL.");
    } else {
      fail(`Unknown argument: ${arg}`);
    }
    let url;
    try {
      url = new URL(raw);
    } catch {
      fail("A deployment URL is not a valid absolute URL.");
    }
    const isLocalHttp = url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
    requireCondition(url.protocol === "https:" || isLocalHttp,
      "Deployment URLs must use HTTPS. HTTP is allowed only for localhost fixtures.");
    requireCondition(!url.username && !url.password && !url.search && !url.hash,
      "URLs must not include credentials, a query, or a fragment.");
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/`;
    urls.push(url);
  }
  requireCondition(urls.length > 0, "Supply at least one explicitly verified deployment URL with --url.");
  requireCondition(urls.length <= MAX_TARGETS, `Supply no more than ${MAX_TARGETS} deployment URLs.`);
  return { help: false, urls };
}

async function readExpectations() {
  const [seoSource, discoverySource] = await Promise.all([
    readFile(new URL("../src/lib/seo.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/discovery.ts", import.meta.url), "utf8"),
  ]);
  const origin = seoSource.match(/export const SITE_ORIGIN\s*=\s*["'](https:\/\/[^/"']+)\/?["']/)?.[1];
  const signal = discoverySource.match(/export const PUBLIC_CONTENT_SIGNAL\s*=\s*["']([^"']+)["']/)?.[1];
  requireCondition(origin, "Could not read the staged canonical origin from src/lib/seo.ts.");
  requireCondition(signal, "Could not read the staged public content signal from src/lib/discovery.ts.");
  return { origin, signal };
}

function hasAcceptVary(response) {
  return response.headers.get("vary")?.split(",").some(token =>
    token.trim() === "*" || token.trim().toLowerCase() === "accept") ?? false;
}

function contentTypeIs(response, pattern) {
  return pattern.test(response.headers.get("content-type") ?? "");
}

function extractCanonical(html, page = "Page") {
  const matches = [];
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = Object.fromEntries(
      [...tag[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
        .map(match => [match[1].toLowerCase(), match[2] ?? match[3] ?? ""]),
    );
    if (attributes.rel?.toLowerCase().split(/\s+/).includes("canonical")) matches.push(attributes.href);
  }
  requireCondition(matches.length === 1 && matches[0], `${page} must contain exactly one canonical link.`);
  return matches[0];
}

function canonicalRoot(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail("Homepage canonical URL is invalid.");
  }
  requireCondition(url.protocol === "https:" && url.pathname === "/" && !url.search && !url.hash,
    "Homepage canonical must be an HTTPS site root.");
  return url.origin;
}

function requireSignal(response, signal) {
  requireCondition(response.headers.get("content-signal") === signal, "Content-Signal does not match the staged public signal.");
}

function assertXml(response, body) {
  requireCondition(contentTypeIs(response, /^(?:application|text)\/xml\b/i), "Expected an XML content type.");
  requireCondition(/^\s*<\?xml\b/i.test(body), "Expected an XML document.");
}

function absoluteUrl(base, path) {
  const prefix = base.pathname.replace(/\/+$/, "");
  return new URL(`${prefix}${path}`, base.origin);
}

function isCanonicalSharePath(path, kind) {
  if (kind === "profiles") {
    const match = path.match(/^\/profile\/([^/]+)$/);
    if (!match) return false;
    const slug = match[1];
    if (/^[1-9]\d{0,9}$/.test(slug)) return Number(slug) <= 2_147_483_647;
    return /^[a-z0-9_]{3,32}$/.test(slug) && !/^\d+$/.test(slug);
  }
  if (kind === "posts") {
    const match = path.match(/^\/post\/([1-9]\d{0,9})$/);
    return !!match && Number(match[1]) <= 2_147_483_647;
  }
  return false;
}

async function readBoundedBody(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) fail(`Response exceeded the ${MAX_BODY_BYTES}-byte safety limit.`);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const joined = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

async function request(target, path, { method = "GET", accept, syntheticMarker = false } = {}) {
  requireCondition(method === "GET" || method === "HEAD", "Only anonymous GET and HEAD requests are permitted.");
  let url = absoluteUrl(target.url, path);
  const headers = {};
  if (accept) headers.Accept = accept;
  if (syntheticMarker) headers.Cookie = "discovery_probe=synthetic-marker";

  for (let redirects = 0; ; redirects++) {
    target.requestCount++;
    requireCondition(target.requestCount <= MAX_REQUESTS_PER_TARGET,
      `Request limit of ${MAX_REQUESTS_PER_TARGET} reached for this deployment.`);
    const response = await fetch(url, {
      method,
      headers,
      credentials: "omit",
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      requireCondition(redirects < MAX_REDIRECTS, `More than ${MAX_REDIRECTS} redirects.`);
      const location = response.headers.get("location");
      requireCondition(location, "Redirect response did not include a location.");
      const next = new URL(location, url);
      requireCondition(next.protocol === "https:" ||
        (next.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]", "::1"].includes(next.hostname)),
      "Redirect attempted to downgrade to an unapproved protocol.");
      requireCondition(!next.username && !next.password, "Redirect attempted to include URL credentials.");
      await response.body?.cancel().catch(() => {});
      url = next;
      continue;
    }
    const body = method === "HEAD" ? "" : await readBoundedBody(response);
    return { response, body, url };
  }
}

function checkRunner(target, expectations) {
  const results = [];
  return {
    results,
    async check(label, run) {
      try {
        await run();
        results.push({ ok: true, label });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unexpected check failure.";
        results.push({ ok: false, label, message });
      }
    },
    async get(path, options) {
      return request(target, path, options);
    },
    expectations,
  };
}

export async function verifyDeployment(inputUrl, expectations) {
  const target = { url: inputUrl, requestCount: 0 };
  const runner = checkRunner(target, expectations);
  const { check, get } = runner;
  let canonical;

  await check("homepage HTML and default negotiation", async () => {
    const cases = [
      ["default Accept", undefined],
      ["wildcard Accept", "*/*"],
      ["text wildcard Accept", "text/*"],
      ["HTML Accept", "text/html"],
      ["HTML and Markdown tie", "text/html, text/markdown"],
      ["Markdown loses quality tie", "text/html;q=0.9,text/markdown;q=0.8"],
      ["Markdown explicitly excluded", "text/markdown;q=0"],
      ["Markdown exclusion overrides wildcard", "text/markdown;q=0,*/*;q=1"],
      ["unsupported Accept", "application/json"],
    ];
    for (const [label, accept] of cases) {
      const { response, body } = await get("/", { accept });
      requireCondition(response.status === 200, `${label}: expected HTTP 200.`);
      requireCondition(contentTypeIs(response, /^text\/html\b/i), `${label}: expected HTML.`);
      requireSignal(response, expectations.signal);
      requireCondition(hasAcceptVary(response), `${label}: missing Vary: Accept.`);
      requireCondition(!body.includes("synthetic-marker"), `${label}: echoed a synthetic request marker.`);
      const found = canonicalRoot(extractCanonical(body, "Homepage"));
      requireCondition(found === expectations.origin, `${label}: canonical does not match the staged site origin.`);
      requireCondition(canonical === undefined || canonical === found, `${label}: canonical changed across homepage requests.`);
      canonical = found;
    }
  });

  await check("homepage Markdown negotiation and privacy", async () => {
    const markdownAccepts = ["text/markdown", "text/html;q=0.8,text/markdown;q=0.9"];
    let markdown;
    for (const accept of markdownAccepts) {
      const { response, body } = await get("/", { accept });
      requireCondition(response.status === 200, "Expected HTTP 200.");
      requireCondition(response.headers.get("content-type") === "text/markdown; charset=utf-8",
        "Expected UTF-8 Markdown.");
      requireCondition(hasAcceptVary(response), "Missing Vary: Accept.");
      requireCondition(response.headers.get("cache-control") === "public, max-age=300",
        "Markdown must use the five-minute public cache.");
      requireCondition(response.headers.get("x-content-type-options") === "nosniff", "Missing nosniff.");
      requireSignal(response, expectations.signal);
      requireCondition(body.startsWith("# MoFeet\n"), "Markdown body is not the expected homepage representation.");
      requireCondition(!body.includes("synthetic-marker"), "Markdown echoed a synthetic request marker.");
      requireCondition(canonical && body.includes(`[Homepage](${canonical}/)`),
        "Markdown homepage link does not match the staged canonical origin.");
      requireCondition(markdown === undefined || body === markdown, "Markdown changed between equivalent Accept values.");
      markdown = body;
    }

    const marker = "discovery_probe=synthetic-marker";
    const marked = await get(`/?${marker}`, { accept: "text/markdown", syntheticMarker: true });
    requireCondition(marked.response.status === 200 &&
      marked.response.headers.get("content-type") === "text/markdown; charset=utf-8",
    "Synthetic query/cookie request did not receive Markdown.");
    requireCondition(marked.body === markdown && !marked.body.includes("synthetic-marker"),
      "Homepage representation changed or echoed a synthetic query/cookie marker.");

    const head = await get("/", { method: "HEAD", accept: "text/markdown" });
    requireCondition(head.response.status === 200, "Markdown HEAD expected HTTP 200.");
    requireCondition(head.body === "", "HEAD response unexpectedly had a body.");
    requireCondition(head.response.headers.get("content-type") === "text/markdown; charset=utf-8",
      "Markdown HEAD selected a different representation.");
    requireCondition(head.response.headers.get("content-length") === String(Buffer.byteLength(markdown)),
      "Markdown HEAD content length does not match GET.");
    requireCondition(head.response.headers.get("cache-control") === "public, max-age=300",
      "Markdown HEAD cache policy does not match GET.");
    requireCondition(head.response.headers.get("x-content-type-options") === "nosniff", "Markdown HEAD missing nosniff.");
    requireSignal(head.response, expectations.signal);
    requireCondition(hasAcceptVary(head.response), "Markdown HEAD missing Vary: Accept.");
  });

  const docChecks = [
    {
      path: "/robots.txt",
      label: "robots.txt public discovery policy",
      type: /^text\/plain\b/i,
      validate(body) {
        requireCondition(body.includes("User-agent: *") && body.includes("Allow: /"),
          "Robots file is missing the general public allow rule.");
        requireCondition(/User-agent: GPTBot[\s\S]*?User-agent: ClaudeBot[\s\S]*?User-agent: Applebot-Extended[\s\S]*?Disallow: \//.test(body),
          "Robots file is missing the dedicated training-crawler restrictions.");
        requireCondition(body.includes(`Sitemap: ${expectations.origin}/sitemap.xml`),
          "Robots file does not point to the staged canonical static sitemap.");
        requireCondition(body.includes(`Sitemap: ${expectations.origin}/sitemaps/public.xml`),
          "Robots file does not advertise the staged public sitemap endpoint.");
      },
    },
    {
      path: "/sitemap.xml",
      label: "static sitemap availability and canonical URLs",
      type: /^(?:application|text)\/xml\b/i,
      validate(body) {
        requireCondition(/<urlset\b/.test(body), "Static sitemap is not a URL set.");
        const urls = [...body.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
        requireCondition(urls.length > 0, "Static sitemap contains no URLs.");
        requireCondition(urls.every(url => url.startsWith(`${expectations.origin}/`)),
        "Static sitemap contains a URL outside the staged canonical origin.");
        requireCondition(!/<loc>[^<]*\/(?:settings|messages|mint|wallet|notifications)(?:\/|<)/i.test(body),
          "Static sitemap includes a private app route.");
      },
    },
    {
      path: "/llms.txt",
      label: "llms.txt public discovery guide",
      type: /^text\/plain\b/i,
      validate(body) {
        requireCondition(body.trim().length > 0, "llms.txt is empty.");
        requireCondition(body.includes("MoFeet"), "llms.txt does not identify the project.");
      },
    },
    {
      path: "/llms-full.txt",
      label: "llms-full.txt public discovery guide",
      type: /^text\/plain\b/i,
      validate(body) {
        requireCondition(body.trim().length > 0, "llms-full.txt is empty.");
        requireCondition(body.includes("MoFeet"), "llms-full.txt does not identify the project.");
      },
    },
  ];

  for (const item of docChecks) {
    await check(item.label, async () => {
      const { response, body } = await get(item.path);
      requireCondition(response.status === 200, `Expected HTTP 200, received ${response.status}.`);
      requireCondition(contentTypeIs(response, item.type), "Unexpected content type.");
      requireSignal(response, expectations.signal);
      item.validate(body);
    });
  }

  for (const view of PUBLIC_FEED_VIEWS) {
    await check(`${view.label} public Content-Signal`, async () => {
      for (const method of ["GET", "HEAD"]) {
        const { response, body } = await get(view.path, { method, accept: "text/html" });
        requireCondition(response.status === 200, `${method}: expected HTTP 200, received ${response.status}.`);
        requireCondition(contentTypeIs(response, /^text\/html\b/i), `${method}: expected HTML.`);
        requireSignal(response, expectations.signal);
        if (method === "HEAD") requireCondition(body === "", "HEAD response unexpectedly had a body.");
      }
    });
  }

  let stagedSitemapBody;
  await check("staged public sitemap index availability", async () => {
    const { response, body } = await get("/sitemaps/public.xml");
    requireCondition(response.status === 200, `Expected HTTP 200, received ${response.status}.`);
    assertXml(response, body);
    requireSignal(response, expectations.signal);
    requireCondition(/<sitemapindex\b/.test(body), "Staged public sitemap must return a sitemap index.");
    const locations = [...body.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
    for (const location of locations) {
      const child = new URL(location);
      requireCondition(child.origin === expectations.origin &&
        !child.username && !child.password &&
        /^\/sitemaps\/(?:profiles|posts)-[1-9]\d{0,2}\.xml$/.test(child.pathname) &&
        !child.search && !child.hash,
      "Staged sitemap index contains a noncanonical or unsupported child URL.");
    }
    stagedSitemapBody = body;
  });

  if (stagedSitemapBody) {
    const sitemapLocations = [...stagedSitemapBody.matchAll(/<loc>(.*?)<\/loc>/g)]
      .map(match => new URL(match[1]));
    const firstChildByKind = ["profiles", "posts"]
      .map(kind => sitemapLocations.find(url => url.pathname.startsWith(`/sitemaps/${kind}-`)))
      .filter(Boolean);
    const children = [...new Set([
      ...firstChildByKind,
      ...sitemapLocations.slice(0, MAX_SITEMAP_CHILD_CHECKS),
    ])].slice(0, MAX_SITEMAP_CHILD_CHECKS);
    const shareSamples = { profiles: [], posts: [] };
    for (const childUrl of children) {
      const path = childUrl.pathname;
      const kind = path.match(/^\/sitemaps\/(profiles|posts)-/)?.[1];
      await check(`staged sitemap page sample ${path}`, async () => {
        const { response, body } = await get(path);
        requireCondition(response.status === 200, `Expected HTTP 200, received ${response.status}.`);
        assertXml(response, body);
        requireSignal(response, expectations.signal);
        requireCondition(/<urlset\b/.test(body), "Staged sitemap page must return a URL set.");
        const locations = [...body.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
        requireCondition(locations.every(location =>
          location.startsWith(`${expectations.origin}/`)), "Staged sitemap page contains a noncanonical URL.");
        for (const location of locations) {
          const url = new URL(location);
          requireCondition(url.origin === expectations.origin && !url.search && !url.hash,
            "Staged sitemap page contains a noncanonical share URL.");
          if (kind && isCanonicalSharePath(url.pathname, kind) &&
              shareSamples[kind].length < MAX_SHARE_SAMPLES_PER_KIND &&
              !shareSamples[kind].includes(url.pathname)) {
            shareSamples[kind].push(url.pathname);
          }
        }
      });
    }
    for (const [kind, paths] of Object.entries(shareSamples)) {
      const label = kind === "profiles" ? "profile" : "post";
      await check(`public ${label} share sample availability`, async () => {
        requireCondition(paths.length > 0, `No canonical public ${label} routes were found in the sampled sitemap pages.`);
      });
      for (const path of paths) {
        await check(`public share canonical URL ${path}`, async () => {
          const { response, body } = await get(path, { accept: "text/html" });
          requireCondition(response.status === 200,
            `GET: expected HTTP 200, received ${response.status}.`);
          requireCondition(contentTypeIs(response, /^text\/html\b/i), "GET: expected HTML.");
          const canonicalUrl = extractCanonical(body, `Public page ${path}`);
          requireCondition(canonicalUrl === `${expectations.origin}${path}`,
            `Canonical URL must match this page's public path (${expectations.origin}${path}).`);
        });
        await check(`public share Content-Signal ${path}`, async () => {
          for (const method of ["GET", "HEAD"]) {
            const { response, body } = await get(path, { method, accept: "text/html" });
            requireCondition(response.status === 200,
              `${method}: expected HTTP 200, received ${response.status}.`);
            requireCondition(contentTypeIs(response, /^text\/html\b/i), `${method}: expected HTML.`);
            requireSignal(response, expectations.signal);
            if (method === "HEAD") requireCondition(body === "", "HEAD response unexpectedly had a body.");
          }
        });
      }
    }
  }

  for (const path of PRIVATE_PATHS) {
    await check(`private-page indexing boundary ${path}`, async () => {
      const { response, body } = await get(path, { accept: "text/html" });
      requireCondition(response.status === 200, `Expected HTTP 200, received ${response.status}.`);
      requireCondition(contentTypeIs(response, /^text\/html\b/i), "Expected an HTML private-page shell.");
      requireCondition(/<meta\b[^>]*\bname=["']robots["'][^>]*\bcontent=["'][^"']*\bnoindex\b/i.test(body),
        "Private page is missing its noindex directive.");
      requireCondition(response.headers.get("content-signal") === null,
        "Private page unexpectedly carries the public Content-Signal.");
    });
  }

  return {
    input: `${target.url.origin}${target.url.pathname}`,
    canonical,
    results: runner.results,
    requests: target.requestCount,
  };
}

function helpText() {
  return [
    "Read-only live discovery verification",
    "",
    "Usage:",
    "  pnpm --filter @workspace/monad-feet run verify:live-discovery -- --url https://verified.example/",
    "  pnpm --filter @workspace/monad-feet run verify:live-discovery -- --url https://host-a/ --url https://host-b/",
    "",
    "Supply only deployment URLs you have independently verified. No URL is guessed.",
    "The command makes bounded anonymous GET/HEAD requests only; it never publishes or writes data.",
  ].join("\n");
}

async function main(args) {
  const parsed = parseTargetUrls(args);
  if (parsed.help) {
    console.log(helpText());
    return 0;
  }
  const expectations = await readExpectations();
  const reports = [];
  for (const url of parsed.urls) reports.push(await verifyDeployment(url, expectations));

  for (const report of reports) {
    console.log(`\n${report.input} (canonical: ${report.canonical ?? "not established"}, ${report.requests} bounded requests)`);
    for (const result of report.results) {
      console.log(`${result.ok ? "PASS" : "FAIL"} ${result.label}${result.message ? ` — ${result.message}` : ""}`);
    }
  }
  const failures = reports.flatMap(report => report.results.filter(result => !result.ok));
  console.log(`\n${reports.length} deployment(s), ${reports.reduce((n, report) => n + report.results.length, 0)} checks, ${failures.length} failure(s).`);
  return failures.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  }).catch(error => {
    console.error(`Live discovery verification could not run: ${error instanceof Error ? error.message : "unexpected error"}`);
    process.exitCode = 1;
  });
}
