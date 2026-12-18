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
        process.env.PUBLIC_UMAMI_SCRIPT_URL || "https://example.com/script.js",
      PUBLIC_UMAMI_WEBSITE_ID: process.env.PUBLIC_UMAMI_WEBSITE_ID || "test-id",
    },
    stdio: "pipe",
  });
}

function extractTag(html, tagName, className, label) {
  const regex = new RegExp(
    `<${tagName}\\s+class="${className}"[^>]*>[\\s\\S]*?<\\/${tagName}>`,
  );
  const match = html.match(regex);
  assert.ok(match, `${label}: expected <${tagName} class="${className}">`);
  return match[0];
}

function normalizeRouteHrefs(markup) {
  return markup
    .replaceAll('href="/#', 'href="#')
    .replaceAll('href="/"', 'href="#"');
}

test("dist/index.html and dist/404.html render synchronized header and footer with route-appropriate hrefs", async () => {
  ensureBuiltDist();

  const [indexHtml, notFoundHtml] = await Promise.all(
    pages.map((page) =>
      readFile(new URL(`../${page}`, import.meta.url), "utf8"),
    ),
  );

  const indexHeader = extractTag(indexHtml, "header", "wrap nav", "index.html");
  const notFoundHeader = extractTag(
    notFoundHtml,
    "header",
    "wrap nav",
    "404.html",
  );
  const indexFooter = extractTag(indexHtml, "footer", "wrap", "index.html");
  const notFoundFooter = extractTag(notFoundHtml, "footer", "wrap", "404.html");

  // Homepage route-specific hrefs
  assert.match(
    indexHeader,
    /<a class="wordmark" href="#" aria-label="Hevy MCP home">/,
  );
  assert.match(indexHeader, /<a href="#possibilities">What it does<\/a>/);
  assert.match(indexHeader, /<a href="#how">How it works<\/a>/);
  assert.match(
    indexHeader,
    /<a class="nav-cta" href="#setup">\s*Set up\s*<span aria-hidden="true">↗<\/span>\s*<\/a>/,
  );
  assert.match(
    indexFooter,
    /<a class="wordmark" href="#" aria-label="Hevy MCP home">/,
  );

  // 404 route-specific hrefs
  assert.match(
    notFoundHeader,
    /<a class="wordmark" href="\/" aria-label="Hevy MCP home">/,
  );
  assert.match(notFoundHeader, /<a href="\/#possibilities">What it does<\/a>/);
  assert.match(notFoundHeader, /<a href="\/#how">How it works<\/a>/);
  assert.match(
    notFoundHeader,
    /<a class="nav-cta" href="\/#setup">\s*Set up\s*<span aria-hidden="true">↗<\/span>\s*<\/a>/,
  );
  assert.match(
    notFoundFooter,
    /<a class="wordmark" href="\/" aria-label="Hevy MCP home">/,
  );

  // Header and footer markup must stay identical across routes once hrefs are normalized
  assert.equal(
    normalizeRouteHrefs(notFoundHeader),
    indexHeader,
    "header markup should match between index.html and 404.html",
  );
  assert.equal(
    normalizeRouteHrefs(notFoundFooter),
    indexFooter,
    "footer markup should match between index.html and 404.html",
  );

  // after-footer slot: index.html renders #copy-status after </footer>, 404.html renders no extra elements
  const indexAfterFooter = indexHtml.slice(
    indexHtml.indexOf("</footer>") + "</footer>".length,
    indexHtml.indexOf("</body>"),
  );
  assert.match(
    indexAfterFooter,
    /<div id="copy-status" class="sr-only" role="status" aria-live="polite"><\/div>/,
    "index.html should render #copy-status after </footer>",
  );

  const notFoundAfterFooter = notFoundHtml
    .slice(
      notFoundHtml.indexOf("</footer>") + "</footer>".length,
      notFoundHtml.indexOf("</body>"),
    )
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
    .trim();
  assert.equal(
    notFoundAfterFooter,
    "",
    "404.html should not render extra wrapper elements after </footer>",
  );
});
