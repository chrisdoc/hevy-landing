import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const pages = ["dist/index.html", "dist/404.html"];

test("built pages preload critical Latin WOFF2 fonts matching @font-face URLs", async () => {
  for (const page of pages) {
    const pageUrl = new URL(`../${page}`, import.meta.url);
    assert.ok(
      existsSync(pageUrl),
      `Missing ${page}. Run "npm run pretest" or "npm test" to build dist/ first.`,
    );
    const html = await readFile(pageUrl, "utf8");
    const tags = [...html.matchAll(/<link\s+rel="preload"[^>]*>/g)].map(
      (match) => match[0],
    );

    assert.equal(tags.length, 2, `${page}: expected 2 font preload tags`);

    for (const tag of tags) {
      assert.match(
        tag,
        /\bas="font"/,
        `${page}: preload must specify as="font"`,
      );
      assert.match(
        tag,
        /\btype="font\/woff2"/,
        `${page}: preload must specify type="font/woff2"`,
      );
      assert.match(
        tag,
        /\bcrossorigin\b/,
        `${page}: preload must include crossorigin`,
      );
    }

    const hrefs = tags
      .map((tag) => {
        const match = tag.match(/\bhref="([^"]+)"/);
        assert.ok(match, `${page}: preload tag must include href`);
        return match[1];
      })
      .sort();

    const latinFaces = [
      ...html.matchAll(/src:url\(([^)]+-latin-wght-[^)]+\.woff2)\)/g),
    ]
      .map((match) => match[1])
      .sort();

    assert.deepEqual(
      hrefs,
      latinFaces,
      `${page}: preload hrefs must match @font-face Latin WOFF2 URLs`,
    );
  }
});
