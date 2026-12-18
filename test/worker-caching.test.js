import assert from "node:assert/strict";
import {
  access,
  copyFile,
  mkdtemp,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { unstable_startWorker } from "wrangler";
import workerHandler, { securityHeaders } from "../src/worker.ts";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = join(rootDir, "dist");
const RECORDER_MARKER = 'src="/recorder-loader.js"';
const CLOUDFLARE_CONTROL_FILES = new Set([
  "/_headers",
  "/_redirects",
  "/.assetsignore",
]);

function parseVaryTokens(varyHeader) {
  return (varyHeader ?? "")
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

function assertHtmlCacheIsolation(response, label) {
  assert.equal(
    response.headers.get("cache-control"),
    "private, no-store",
    `${label}: expected Cache-Control: private, no-store`,
  );
  assert.ok(
    parseVaryTokens(response.headers.get("vary")).includes("cf-ipcountry"),
    `${label}: expected Vary to include CF-IPCountry`,
  );
  assert.equal(
    response.headers.get("etag"),
    null,
    `${label}: expected ETag to be stripped from HTML responses`,
  );
}

async function hasBuiltDist() {
  try {
    await access(new URL("../dist/index.html", import.meta.url));
    return true;
  } catch {
    return false;
  }
}

async function listFilesRecursive(dir, baseDir = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(fullPath, baseDir)));
    } else if (entry.isFile()) {
      const relativePath = relative(baseDir, fullPath).split(sep).join("/");
      files.push(`/${relativePath}`);
    }
  }
  return files.sort();
}

describe("worker geo HTML cache isolation", () => {
  let worker;
  let tempAssetsDir;

  before(async () => {
    if (await hasBuiltDist()) {
      worker = await unstable_startWorker({ config: "wrangler.jsonc" });
      return;
    }

    tempAssetsDir = await mkdtemp(join(tmpdir(), "hevy-landing-assets-"));
    await writeFile(
      join(tempAssetsDir, "index.html"),
      "<!doctype html><html><body><h1>Hevy MCP</h1></body></html>",
    );
    await writeFile(
      join(tempAssetsDir, "404.html"),
      "<!doctype html><html><body><h1>Not Found</h1></body></html>",
    );
    await writeFile(
      join(tempAssetsDir, "robots.txt"),
      "User-agent: *\nAllow: /\n",
    );
    await copyFile(
      join(rootDir, "public", "_headers"),
      join(tempAssetsDir, "_headers"),
    );

    worker = await unstable_startWorker({
      entrypoint: "src/worker.ts",
      compatibilityDate: "2026-07-20",
      assets: {
        directory: tempAssetsDir,
        binding: "ASSETS",
        run_worker_first: true,
        not_found_handling: "404-page",
      },
    });
  });

  after(async () => {
    await worker?.dispose();
    if (tempAssetsDir) {
      await rm(tempAssetsDir, { recursive: true, force: true });
    }
  });

  test("isolates US and DE HTML responses and prevents cross-country 304 revalidation", async () => {
    const resUS = await worker.fetch("http://hevy-mcp.dev/", {
      cf: { country: "US" },
    });
    const bodyUS = await resUS.text();

    const resDE = await worker.fetch("http://hevy-mcp.dev/", {
      cf: { country: "DE" },
    });
    const bodyDE = await resDE.text();

    assert.equal(resUS.status, 200);
    assert.equal(resDE.status, 200);
    assert.ok(
      bodyUS.includes(RECORDER_MARKER),
      "US HTML should include recorder.js",
    );
    assert.ok(
      !bodyDE.includes(RECORDER_MARKER),
      "DE HTML must not include recorder.js",
    );

    assertHtmlCacheIsolation(resUS, "US /");
    assertHtmlCacheIsolation(resDE, "DE /");

    const etagUS = resUS.headers.get("etag");
    const etagDE = resDE.headers.get("etag");
    assert.ok(etagUS === null || etagUS !== etagDE);

    const resDERevalidate = etagUS
      ? await worker.fetch("http://hevy-mcp.dev/", {
          cf: { country: "DE" },
          headers: { "If-None-Match": etagUS },
        })
      : null;
    assert.notEqual(resDERevalidate?.status, 304);

    // Also verify wildcard conditional revalidation cannot return 304 on HTML.
    const resDEWildcard = await worker.fetch("http://hevy-mcp.dev/", {
      cf: { country: "DE" },
      headers: { "If-None-Match": "*" },
    });
    const bodyDEWildcard = await resDEWildcard.text();
    assert.equal(resDEWildcard.status, 200);
    assert.ok(!bodyDEWildcard.includes(RECORDER_MARKER));
    assertHtmlCacheIsolation(resDEWildcard, "DE If-None-Match: *");

    const resUSWildcard = await worker.fetch("http://hevy-mcp.dev/", {
      cf: { country: "US" },
      headers: { "If-None-Match": "*" },
    });
    const bodyUSWildcard = await resUSWildcard.text();
    assert.equal(resUSWildcard.status, 200);
    assert.ok(bodyUSWildcard.includes(RECORDER_MARKER));
    assertHtmlCacheIsolation(resUSWildcard, "US If-None-Match: *");
  });

  test("isolates HTML responses when cf.country is missing and on 404 HTML pages", async () => {
    const resUnknownCountry = await worker.fetch("http://hevy-mcp.dev/", {
      cf: { country: null },
    });
    const bodyUnknown = await resUnknownCountry.text();

    assert.equal(resUnknownCountry.status, 200);
    assert.ok(
      !bodyUnknown.includes(RECORDER_MARKER),
      "requests without cf.country must not include recorder.js",
    );
    assertHtmlCacheIsolation(resUnknownCountry, "missing country /");

    const res404 = await worker.fetch("http://hevy-mcp.dev/does-not-exist", {
      cf: { country: "DE" },
    });
    const body404 = await res404.text();

    assert.equal(res404.status, 404);
    assert.ok(!body404.includes(RECORDER_MARKER));
    assertHtmlCacheIsolation(res404, "DE 404.html");
  });

  test("preserves existing static caching headers and 304 revalidation on non-HTML assets", async () => {
    const resRobots = await worker.fetch("http://hevy-mcp.dev/robots.txt", {
      cf: { country: "US" },
    });
    await resRobots.text();

    assert.equal(resRobots.status, 200);
    assert.match(
      resRobots.headers.get("cache-control") ?? "",
      /public/i,
      "static non-HTML asset should retain public Cache-Control",
    );
    assert.ok(
      !parseVaryTokens(resRobots.headers.get("vary")).includes("cf-ipcountry"),
      "static non-HTML asset should not add CF-IPCountry to Vary",
    );

    const robotsEtag = resRobots.headers.get("etag");
    assert.ok(robotsEtag, "static non-HTML asset should retain ETag");

    const resRobotsRevalidate = await worker.fetch(
      "http://hevy-mcp.dev/robots.txt",
      {
        cf: { country: "DE" },
        headers: { "If-None-Match": robotsEtag },
      },
    );
    assert.equal(resRobotsRevalidate.status, 304);
  });

  test("applies long-lived Cache-Control headers to static assets while keeping crawler revalidation", async (t) => {
    if (!(await hasBuiltDist())) {
      t.skip("requires built dist/ assets");
      return;
    }

    await assert.doesNotReject(
      access(join(distDir, "_headers")),
      "expected dist/_headers to be copied from public/_headers",
    );

    const distPaths = await listFilesRecursive(distDir);
    const staticAssetPaths = distPaths.filter(
      (assetPath) =>
        !assetPath.endsWith(".html") &&
        !CLOUDFLARE_CONTROL_FILES.has(assetPath),
    );

    const astroAssets = staticAssetPaths.filter((p) =>
      p.startsWith("/_astro/"),
    );
    const demoAssets = staticAssetPaths.filter((p) => p.startsWith("/demo/"));
    const rootCachedAssets = [
      "/recorder.js",
      "/favicon.svg",
      "/og-card.png",
      "/og-card.svg",
    ];

    assert.ok(astroAssets.length > 0, "expected built /_astro/* assets");
    assert.ok(demoAssets.length > 0, "expected /demo/* assets");

    for (const assetPath of astroAssets) {
      const res = await worker.fetch(`http://hevy-mcp.dev${assetPath}`);
      await res.arrayBuffer();
      assert.equal(res.status, 200, `${assetPath}: expected 200`);
      assert.equal(
        res.headers.get("cache-control"),
        "public, max-age=31536000, immutable",
        `${assetPath}: expected immutable 1-year Cache-Control`,
      );
    }

    for (const assetPath of rootCachedAssets) {
      assert.ok(
        staticAssetPaths.includes(assetPath),
        `expected ${assetPath} in dist/`,
      );
      const res = await worker.fetch(`http://hevy-mcp.dev${assetPath}`);
      await res.arrayBuffer();
      assert.equal(res.status, 200, `${assetPath}: expected 200`);
      const cacheControl = res.headers.get("cache-control") ?? "";
      assert.equal(
        cacheControl,
        "public, max-age=86400, stale-while-revalidate=604800",
        `${assetPath}: expected 1-day Cache-Control with stale-while-revalidate`,
      );
      assert.match(cacheControl, /\bpublic\b/i);
      assert.doesNotMatch(cacheControl, /\bmax-age=0\b/i);
    }

    for (const assetPath of demoAssets) {
      const res = await worker.fetch(`http://hevy-mcp.dev${assetPath}`);
      await res.arrayBuffer();
      assert.equal(res.status, 200, `${assetPath}: expected 200`);
      const cacheControl = res.headers.get("cache-control") ?? "";
      assert.equal(
        cacheControl,
        "public, max-age=604800, stale-while-revalidate=2592000",
        `${assetPath}: expected 7-day Cache-Control with stale-while-revalidate`,
      );
      assert.match(cacheControl, /\bpublic\b/i);
      assert.doesNotMatch(cacheControl, /\bmax-age=0\b/i);
    }

    // Only crawler files (/robots.txt and /sitemap*.xml) should keep max-age=0.
    const maxAgeZeroAssets = [];
    for (const assetPath of staticAssetPaths) {
      const res = await worker.fetch(`http://hevy-mcp.dev${assetPath}`);
      await res.arrayBuffer();
      const cacheControl = res.headers.get("cache-control") ?? "";
      if (/\bmax-age=0\b/i.test(cacheControl)) {
        maxAgeZeroAssets.push(assetPath);
      }
    }

    assert.deepEqual(
      maxAgeZeroAssets,
      ["/robots.txt", "/sitemap-0.xml", "/sitemap-index.xml"],
      "only crawler files should retain max-age=0",
    );

    const resHeadersFile = await worker.fetch("http://hevy-mcp.dev/_headers");
    await resHeadersFile.text();
    assert.equal(
      resHeadersFile.status,
      404,
      "/_headers control file must not be served publicly",
    );
  });

  test("applies all 6 security headers to bypassed static assets and wildcard 404 paths", async () => {
    const paths = [
      "/_astro/security-header-check",
      "/demo/security-header-check",
      "/og-card.svg",
      "/recorder.js",
      "/sitemap-index.xml",
      "/robots.txt",
      "/favicon.svg",
    ];

    for (const assetPath of paths) {
      const response = await worker.fetch(`http://hevy-mcp.dev${assetPath}`, {
        cf: { country: "DE" },
      });
      await response.text();

      for (const [name, expectedValue] of Object.entries(securityHeaders)) {
        assert.equal(
          response.headers.get(name),
          expectedValue,
          `GET ${assetPath}: expected ${name} to match src/worker.ts securityHeaders`,
        );
      }
    }
  });

  test("preserves existing Vary tokens without duplicating CF-IPCountry", async () => {
    const mockEnv = {
      ASSETS: {
        async fetch() {
          return new Response("<html><body>Hello</body></html>", {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "public, max-age=0, must-revalidate",
              vary: "Accept-Encoding",
              etag: '"static-etag"',
            },
          });
        },
      },
    };

    const request = new Request("http://hevy-mcp.dev/");
    const response = await workerHandler.fetch(request, mockEnv);

    assert.equal(response.headers.get("vary"), "Accept-Encoding, CF-IPCountry");
    assertHtmlCacheIsolation(response, "mock Vary: Accept-Encoding");

    const mockEnvWithCountryVary = {
      ASSETS: {
        async fetch() {
          return new Response("<html><body>Hello</body></html>", {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              vary: "Accept-Encoding, cf-ipcountry",
            },
          });
        },
      },
    };

    const dedupedResponse = await workerHandler.fetch(
      request,
      mockEnvWithCountryVary,
    );
    assert.equal(
      dedupedResponse.headers.get("vary"),
      "Accept-Encoding, cf-ipcountry",
    );
  });

  test("re-fetches without conditional headers if ASSETS returns 304 for HTML", async () => {
    const seenIfNoneMatch = [];
    const mockEnv = {
      ASSETS: {
        async fetch(req) {
          seenIfNoneMatch.push(req.headers.get("if-none-match"));
          if (req.headers.has("if-none-match")) {
            return new Response(null, {
              status: 304,
              headers: {
                "content-type": "text/html; charset=utf-8",
                "cache-control": "public, max-age=0, must-revalidate",
                etag: '"static-html-etag"',
              },
            });
          }

          return new Response("<html><body>Hello</body></html>", {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "public, max-age=0, must-revalidate",
              etag: '"static-html-etag"',
            },
          });
        },
      },
    };

    const request = new Request("http://hevy-mcp.dev/", {
      headers: { "If-None-Match": '"static-html-etag"' },
    });
    const response = await workerHandler.fetch(request, mockEnv);
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.equal(body, "<html><body>Hello</body></html>");
    assert.deepEqual(seenIfNoneMatch, ['"static-html-etag"', null]);
    assertHtmlCacheIsolation(response, "mock 304 HTML revalidation");
  });
});
