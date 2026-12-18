import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

for (const page of ["dist/index.html", "dist/404.html"]) {
  test(`${page} inlines only the 2 Latin @font-face rules with no base64 font URIs`, async () => {
    const pageUrl = new URL(`../${page}`, import.meta.url);
    assert.ok(
      existsSync(pageUrl),
      `Missing ${page}. Run "npm test" or "npm run pretest" to build dist/ first.`,
    );
    const html = await readFile(pageUrl, "utf8");
    const fontFaces = html.match(/@font-face\{[^}]*\}/g) ?? [];

    assert.equal(fontFaces.length, 2);
    assert.ok(
      fontFaces.some((rule) => /font-family:[^;]*DM Sans Variable/.test(rule)),
      "expected a DM Sans Variable @font-face rule",
    );
    assert.ok(
      fontFaces.some((rule) => /font-family:[^;]*Manrope Variable/.test(rule)),
      "expected a Manrope Variable @font-face rule",
    );
    assert.equal(html.includes("data:font/woff2"), false);
  });
}

test("dist/_astro emits only the 2 Latin .woff2 font files", async () => {
  const astroAssetsUrl = new URL("../dist/_astro", import.meta.url);
  assert.ok(
    existsSync(astroAssetsUrl),
    'Missing dist/_astro. Run "npm test" or "npm run pretest" to build dist/ first.',
  );
  const assets = await readdir(astroAssetsUrl);
  const woff2Files = assets.filter((file) => file.endsWith(".woff2")).sort();

  assert.equal(woff2Files.length, 2);
  assert.match(woff2Files[0], /^dm-sans-latin-wght-normal\..+\.woff2$/);
  assert.match(woff2Files[1], /^manrope-latin-wght-normal\..+\.woff2$/);
});
