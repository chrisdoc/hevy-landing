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

test('all wordmark links on / and /404 use href="/" and aria-label="Hevy MCP home"', async () => {
  ensureBuiltDist();

  for (const page of pages) {
    const html = await readFile(new URL(`../${page}`, import.meta.url), "utf8");
    const wordmarks = [...html.matchAll(/<a\b[^>]*\bclass="wordmark"[^>]*>/g)];

    assert.equal(wordmarks.length, 2, `${page}: expected 2 .wordmark links`);

    for (const [tag] of wordmarks) {
      assert.match(tag, /\bhref="\/"/, `${page}: wordmark must link to "/"`);
      assert.match(
        tag,
        /\baria-label="Hevy MCP home"/,
        `${page}: wordmark must expose aria-label="Hevy MCP home"`,
      );
    }
  }
});

test('every decorative arrow glyph on / and /404 is wrapped in aria-hidden="true"', async () => {
  ensureBuiltDist();

  for (const page of pages) {
    const html = await readFile(new URL(`../${page}`, import.meta.url), "utf8");
    const totalArrows = (html.match(/↗/g) || []).length;
    const hiddenArrows = (
      html.match(/<span\s+aria-hidden="true">↗<\/span>/g) || []
    ).length;

    assert.ok(totalArrows > 0, `${page}: expected at least one arrow glyph`);
    assert.equal(
      hiddenArrows,
      totalArrows,
      `${page}: found ${totalArrows - hiddenArrows} unhidden ↗ glyph(s)`,
    );
  }
});

test("community quote links keep the hidden arrow inside the muted secondary span", async () => {
  ensureBuiltDist();

  const html = await readFile(
    new URL("../dist/index.html", import.meta.url),
    "utf8",
  );
  const figcaptions = [
    ...html.matchAll(/<figcaption>([\s\S]*?)<\/figcaption>/g),
  ];

  assert.equal(figcaptions.length, 6, "expected 6 community quote figcaptions");

  for (const [, content] of figcaptions) {
    assert.match(
      content,
      /<a\b[^>]*>[^<]*<span>on Reddit <span aria-hidden="true">↗<\/span><\/span><\/a>/,
      "expected hidden arrow inside the muted secondary span",
    );
  }
});

test("copy-prompt button separates its label span from the hidden arrow span", async () => {
  ensureBuiltDist();

  const html = await readFile(
    new URL("../dist/index.html", import.meta.url),
    "utf8",
  );
  const buttonMatch = html.match(
    /<button\b[^>]*\bclass="copy-prompt"[^>]*>([\s\S]*?)<\/button>/,
  );

  assert.ok(buttonMatch, "expected .copy-prompt button in dist/index.html");
  assert.match(
    buttonMatch[1],
    /<span\s+data-copy-label(?:="")?>Copy prompt<\/span>\s*<span\s+aria-hidden="true">↗<\/span>/,
  );
});
