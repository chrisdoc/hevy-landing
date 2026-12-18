import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

function parseHexColor(hex) {
  const normalized = hex.replace(/^#/, "");
  const full =
    normalized.length === 3
      ? normalized
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : normalized;
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHexColor(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("homepage.css defines semantic high-contrast control border tokens while preserving --line", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  const rootMatch = css.match(/:root\s*\{([^}]*)\}/s);
  assert.ok(rootMatch, "expected :root token block");
  const rootBody = rootMatch[1];

  assert.match(rootBody, /--line:\s*#dce1e6;/);
  assert.match(rootBody, /--control-border-light:\s*#6b7a8c;/);
  assert.match(rootBody, /--control-border-dark:\s*#7a8fa6;/);
  assert.match(rootBody, /--control-border-lime:\s*#4b6621;/);

  assert.ok(contrastRatio("#6b7a8c", "#ffffff") >= 4.38);
  assert.ok(contrastRatio("#6b7a8c", "#f2f5f7") >= 4.0);
  assert.ok(contrastRatio("#7a8fa6", "#111d2c") >= 5.09);
  assert.ok(contrastRatio("#7a8fa6", "#2c3a4b") >= 3.47);
  assert.ok(contrastRatio("#4b6621", "#d4fb76") >= 5.53);
  assert.ok(contrastRatio("#4b6621", "#c4ed60") >= 4.84);
});

test("outline buttons apply semantic border tokens and accessible hover backgrounds", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  assert.match(
    css,
    /\.nav-cta\s*\{[^}]*border:\s*1px solid var\(--control-border-light\);[^}]*\}/s,
  );
  assert.match(css, /\.nav-cta:hover\s*\{[^}]*background:\s*#f2f5f7;[^}]*\}/s);

  assert.match(
    css,
    /\.copy\s*\{[^}]*border:\s*1px solid var\(--control-border-dark\);[^}]*\}/s,
  );
  assert.match(css, /\.copy:hover\s*\{[^}]*background:\s*#455265;[^}]*\}/s);

  assert.match(
    css,
    /\.copy-prompt\s*\{[^}]*border:\s*1px solid var\(--control-border-lime\);[^}]*\}/s,
  );
  assert.match(
    css,
    /\.copy-prompt:hover\s*\{[^}]*background:\s*#c4ed60;[^}]*\}/s,
  );

  assert.match(
    css,
    /button:focus-visible,\s*a:focus-visible,\s*summary:focus-visible\s*\{[^}]*outline:\s*3px solid #4283d5;[^}]*\}/s,
  );
});
