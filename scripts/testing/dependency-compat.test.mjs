import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const web = createRequire(new URL("../../artifacts/monad-feet/package.json", import.meta.url));
const inPackage = (parent, name) => createRequire(parent.resolve(name));
const wagmi = inPackage(web, "wagmi");
const connectors = inPackage(wagmi, "@wagmi/connectors");
const baseAccount = inPackage(connectors, "@base-org/account");

function packageRoot(parent, name) {
  let directory = dirname(parent.resolve(name));
  let root;
  while (directory !== dirname(directory)) {
    const manifest = join(directory, "package.json");
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).name === name) {
      root = directory;
    }
    directory = dirname(directory);
  }
  if (root) return root;
  throw new Error(`Cannot find package root for ${name}`);
}

const criterion = {
  type: "evmTypedDataField",
  types: {
    types: { Message: [{ name: "message", type: "string" }] },
    primaryType: "Message",
  },
  conditions: [{ path: "message", match: "hello" }],
};

for (const format of ["_esm", "_cjs"]) {
  test(`Coinbase typed-data validation accepts valid records and rejects malformed values (${format})`, async () => {
    const root = packageRoot(baseAccount, "@coinbase/cdp-sdk");
    const modulePath = join(root, format, "policies/evmSchema.js");
    const schema = format === "_esm"
      ? (await import(pathToFileURL(modulePath).href)).SignEvmTypedDataFieldCriterionSchema
      : baseAccount(modulePath).SignEvmTypedDataFieldCriterionSchema;
    assert.deepEqual(schema.parse(criterion), criterion);
    assert.equal(schema.safeParse({
      ...criterion, types: { ...criterion.types, types: { Message: "not an array" } },
    }).success, false);
    assert.equal(schema.safeParse({
      ...criterion, types: { ...criterion.types, types: { Message: [{ name: 123, type: "string" }] } },
    }).success, false);
  });
}

test("Reown wallet network and theme schemas remain compatible with patched Zod", async () => {
  const provider = inPackage(connectors, "@walletconnect/ethereum-provider");
  const appkit = inPackage(provider, "@reown/appkit");
  const root = packageRoot(appkit, "@reown/appkit-wallet");
  const { AppSwitchNetworkRequest, AppSyncThemeRequest } = await import(
    pathToFileURL(join(root, "dist/esm/src/W3mFrameSchema.js")).href
  );
  assert.deepEqual(AppSwitchNetworkRequest.parse({ chainId: 143 }), { chainId: 143 });
  assert.equal(AppSwitchNetworkRequest.safeParse({ chainId: [] }).success, false);
  const theme = { themeMode: "dark", themeVariables: { color: "#fff", fontSize: 12 } };
  assert.deepEqual(AppSyncThemeRequest.parse(theme), theme);
  assert.equal(AppSyncThemeRequest.safeParse({ themeVariables: { nested: {} } }).success, false);
});

test("RainbowKit's zero-border QR generation remains compatible", async () => {
  const rainbowkit = inPackage(web, "@rainbow-me/rainbowkit");
  const cuer = inPackage(rainbowkit, "cuer");
  const { default: encodeQR } = await import(pathToFileURL(cuer.resolve("qr")).href);
  const grid = encodeQR("wc:fixture@2?relay-protocol=irn", "raw", { border: 0 });
  assert.ok(Array.isArray(grid) && grid.length > 0);
});

test("constrained Zod arrays reject excessive length before parsing each element", async () => {
  const { z } = await import(pathToFileURL(web.resolve("zod")).href);
  let parsed = 0;
  const schema = z.array(z.string().superRefine(() => { parsed++; })).max(2);
  const result = schema.safeParse(Array(10_000).fill("fixture"));
  assert.equal(result.success, false);
  assert.equal(parsed, 0, "oversized constrained arrays must fail before per-element validation");
  assert.ok(result.error.issues.some(issue => issue.code === "too_big"));
});

test("all locked copies of the remediated packages meet their security floors", () => {
  const lock = readFileSync(new URL("../../pnpm-lock.yaml", import.meta.url), "utf8");
  const floors = {
    "body-parser": "2.4.0",
    vite: "7.3.7",
    "decode-uri-component": "0.5.1",
    "follow-redirects": "1.16.2",
    "fast-xml-parser": "5.12.0",
    "markdown-it": "14.3.3",
    zod: "4.6.6",
    hono: "4.13.16",
    lodash: "4.18.1",
    qs: "6.16.1",
    "fast-uri": "3.1.9",
    tmp: "0.2.7",
  };
  for (const [name, floor] of Object.entries(floors)) {
    const versions = [...lock.matchAll(new RegExp(`^  ${name}@(\\d+\\.\\d+\\.\\d+):$`, "gm"))];
    // Removed transitive packages are also a valid remediation. Keep presence
    // checks for the two direct catalog dependencies, but never reinstall an
    // obsolete transitive dependency merely to satisfy this regression test.
    if (name === "vite" || name === "zod") {
      assert.ok(versions.length, `Missing direct catalog dependency: ${name}`);
    }
    for (const [, version] of versions) {
      const actual = version.split(".").map(Number);
      const minimum = floor.split(".").map(Number);
      const difference = actual.map((part, i) => part - minimum[i]).find(value => value !== 0) ?? 0;
      assert.ok(difference >= 0, `${name}@${version} is below patched version ${floor}`);
    }
  }
});
