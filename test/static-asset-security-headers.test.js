import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { securityHeaders } from "../src/worker.ts";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const publicHeadersPath = path.join(rootDir, "public", "_headers");
const distDir = path.join(rootDir, "dist");
const distHeadersPath = path.join(distDir, "_headers");

function ensureDistBuilt() {
  if (
    !existsSync(path.join(distDir, "index.html")) ||
    !existsSync(distHeadersPath)
  ) {
    execFileSync("npm", ["run", "build"], {
      cwd: rootDir,
      env: {
        ...process.env,
        PUBLIC_UMAMI_SCRIPT_URL:
          process.env.PUBLIC_UMAMI_SCRIPT_URL ??
          "https://analytics.example/script.js",
        PUBLIC_UMAMI_WEBSITE_ID:
          process.env.PUBLIC_UMAMI_WEBSITE_ID ?? "test-site-id",
      },
      stdio: "pipe",
    });
  }
}

function parseHeadersFile(source) {
  const rules = new Map();
  let currentPath = null;

  for (const rawLine of source.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    if (!/^\s/.test(rawLine)) {
      currentPath = trimmed;
      if (!rules.has(currentPath)) {
        rules.set(currentPath, {});
      }
      continue;
    }

    assert.ok(
      currentPath !== null,
      `Header line "${rawLine}" appears before any path rule in _headers`,
    );

    const separatorIndex = trimmed.indexOf(":");
    assert.ok(
      separatorIndex > 0,
      `Invalid header line "${rawLine}" in _headers`,
    );

    const name = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim();
    rules.get(currentPath)[name] = value;
  }

  return rules;
}

test("public/_headers matches src/worker.ts securityHeaders and is emitted to dist/_headers", async () => {
  ensureDistBuilt();

  const publicContent = await readFile(publicHeadersPath, "utf8");
  const distContent = await readFile(distHeadersPath, "utf8");

  assert.equal(
    distContent,
    publicContent,
    "Expected Astro build to copy public/_headers verbatim to dist/_headers",
  );

  const rules = parseHeadersFile(publicContent);
  const wildcardHeaders = rules.get("/*");
  assert.ok(wildcardHeaders, "Expected a /* rule in public/_headers");

  assert.deepEqual(
    wildcardHeaders,
    securityHeaders,
    "Expected public/_headers /* headers to match src/worker.ts securityHeaders exactly",
  );
});
