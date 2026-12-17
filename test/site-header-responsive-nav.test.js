import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const pages = ["dist/index.html", "dist/404.html"];

function ensureBuiltDist() {
  if (
    pages.every((page) => existsSync(new URL(`../${page}`, import.meta.url)))
  ) {
    return;
  }

  execFileSync("npm", ["run", "build"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PUBLIC_UMAMI_SCRIPT_URL:
        process.env.PUBLIC_UMAMI_SCRIPT_URL ||
        "https://analytics.example/script.js",
      PUBLIC_UMAMI_WEBSITE_ID:
        process.env.PUBLIC_UMAMI_WEBSITE_ID || "test-website-id",
    },
    stdio: "pipe",
  });
}

test("index.astro and 404.astro share SiteHeader without duplicated <header> markup", async () => {
  const [siteHeader, indexPage, notFoundPage] = await Promise.all([
    readFile(
      new URL("../src/components/SiteHeader.astro", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../src/pages/index.astro", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/404.astro", import.meta.url), "utf8"),
  ]);

  assert.match(siteHeader, /<header\b[^>]*class="wrap nav"/);
  assert.match(siteHeader, /<nav\b[^>]*aria-label="Main navigation"/);

  for (const [name, source] of [
    ["src/pages/index.astro", indexPage],
    ["src/pages/404.astro", notFoundPage],
  ]) {
    assert.match(
      source,
      /import SiteHeader from "\.\.\/components\/SiteHeader\.astro";/,
      `${name} should import SiteHeader`,
    );
    assert.match(
      source,
      /<SiteHeader\s*\/>/,
      `${name} should render SiteHeader`,
    );
    assert.equal(
      /<header\b/.test(source),
      false,
      `${name} should not duplicate raw <header> markup`,
    );
  }
});

test("homepage.css keeps header links visible and wraps navigation on narrow viewports", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  assert.equal(
    /\.nav\s+nav\s*>\s*a:not\(\.nav-cta\)\s*\{[^}]*display:\s*none/s.test(css),
    false,
    "homepage.css must not hide non-CTA navigation links with display: none",
  );

  const mobileNavBlock = css.match(
    /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.nav\s*\{([^}]*)\}[\s\S]*?\.nav\s+nav\s*\{([^}]*)\}/,
  );
  assert.ok(
    mobileNavBlock,
    "expected .nav and .nav nav rules inside @media (max-width: 760px)",
  );
  assert.match(mobileNavBlock[1], /flex-wrap:\s*wrap;/);
  assert.match(mobileNavBlock[2], /flex-wrap:\s*wrap;/);
});

test("built index.html and 404.html render route-aware header links in logical order", async () => {
  ensureBuiltDist();
  const [indexHtml, notFoundHtml] = await Promise.all([
    readFile(new URL("../dist/index.html", import.meta.url), "utf8"),
    readFile(new URL("../dist/404.html", import.meta.url), "utf8"),
  ]);

  const cases = [
    {
      name: "dist/index.html",
      html: indexHtml,
      expectedHrefs: ["#", "#possibilities", "#how", "#setup"],
    },
    {
      name: "dist/404.html",
      html: notFoundHtml,
      expectedHrefs: ["/", "/#possibilities", "/#how", "/#setup"],
    },
  ];

  for (const { name, html, expectedHrefs } of cases) {
    const headerMatch = html.match(
      /<header\b[^>]*class="wrap nav"[^>]*>([\s\S]*?)<\/header>/,
    );
    assert.ok(headerMatch, `${name} should contain <header class="wrap nav">`);

    const hrefs = [
      ...headerMatch[1].matchAll(/<a\b[^>]*\bhref="([^"]+)"/g),
    ].map((m) => m[1]);
    assert.deepEqual(
      hrefs,
      expectedHrefs,
      `${name} should render route-aware header link targets in DOM order`,
    );
    assert.match(headerMatch[1], /What it does/);
    assert.match(headerMatch[1], /How it works/);
    assert.match(headerMatch[1], /Set up/);
  }
});
