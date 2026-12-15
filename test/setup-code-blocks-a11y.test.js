import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("every setup .code-wrap <pre> block is focusable and named as a region", async () => {
  const markup = await readFile(
    new URL("../src/pages/index.astro", import.meta.url),
    "utf8",
  );

  const codeWrapBlocks = [
    ...markup.matchAll(/<div class="code-wrap">([\s\S]*?)<\/div>/g),
  ];

  assert.equal(codeWrapBlocks.length, 4, "expected 4 setup .code-wrap blocks");

  const expectedByCodeId = new Map([
    ["claude-url", "Hosted MCP URL"],
    ["codex-code", "Codex setup commands"],
    ["http-code", "HTTP client configuration"],
    ["local-code", "Local server configuration"],
  ]);
  const seenLabels = new Set();

  for (const [, block] of codeWrapBlocks) {
    const preMatch = block.match(/<pre\b([^>]*)>\s*<code\b([^>]*)>/);
    assert.ok(preMatch, "expected <pre><code> inside .code-wrap");

    const [, preAttrs, codeAttrs] = preMatch;
    const tabindex = preAttrs.match(/\btabindex="([^"]*)"/)?.[1];
    const role = preAttrs.match(/\brole="([^"]*)"/)?.[1];
    const ariaLabel = preAttrs.match(/\baria-label="([^"]*)"/)?.[1];
    const codeId = codeAttrs.match(/\bid="([^"]*)"/)?.[1];
    const copyTarget = block.match(/\bdata-copy="([^"]*)"/)?.[1];

    assert.equal(tabindex, "0", `expected tabindex="0" for #${codeId}`);
    assert.equal(role, "region", `expected role="region" for #${codeId}`);
    assert.ok(ariaLabel && ariaLabel.trim().length > 0, "expected aria-label");
    assert.equal(
      ariaLabel,
      expectedByCodeId.get(codeId),
      `unexpected aria-label for #${codeId}`,
    );
    assert.equal(
      copyTarget,
      codeId,
      `expected [data-copy] to match inner <code id="${codeId}">`,
    );
    assert.equal(
      seenLabels.has(ariaLabel),
      false,
      `duplicate aria-label "${ariaLabel}"`,
    );
    seenLabels.add(ariaLabel);
  }
});

test("homepage.css defines an inset :focus-visible outline for focusable setup <pre> blocks", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  assert.match(
    css,
    /\.code-wrap\s+pre\[tabindex\]:focus-visible\s*\{[^}]*outline:\s*3px solid #4283d5;[^}]*outline-offset:\s*-4px;[^}]*\}/s,
  );
});
