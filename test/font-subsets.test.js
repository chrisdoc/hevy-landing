import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const rootDir = fileURLToPath(new URL("..", import.meta.url));

before(async () => {
  await execFileAsync("npm", ["run", "build"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PUBLIC_UMAMI_SCRIPT_URL:
        process.env.PUBLIC_UMAMI_SCRIPT_URL ||
        "https://analytics.example/script.js",
      PUBLIC_UMAMI_WEBSITE_ID:
        process.env.PUBLIC_UMAMI_WEBSITE_ID || "test-website-id",
    },
  });
});

for (const page of ["dist/index.html", "dist/404.html"]) {
  test(`${page} inlines only the 2 Latin @font-face rules with no base64 font URIs`, async () => {
    const html = await readFile(new URL(`../${page}`, import.meta.url), "utf8");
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
  const assets = await readdir(new URL("../dist/_astro", import.meta.url));
  const woff2Files = assets.filter((file) => file.endsWith(".woff2")).sort();

  assert.equal(woff2Files.length, 2);
  assert.match(woff2Files[0], /^dm-sans-latin-wght-normal\..+\.woff2$/);
  assert.match(woff2Files[1], /^manrope-latin-wght-normal\..+\.woff2$/);
});
