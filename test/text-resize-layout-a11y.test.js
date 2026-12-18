import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("index.astro renders .demo-note as a sibling after .conversation inside .hero-demo", async () => {
  const markup = await readFile(
    new URL("../src/pages/index.astro", import.meta.url),
    "utf8",
  );

  const heroDemoMatch = markup.match(
    /<div class="hero-demo">([\s\S]*?)<\/div>\s*<\/section>/,
  );
  assert.ok(heroDemoMatch, "expected .hero-demo container inside .hero");

  const heroDemoBody = heroDemoMatch[1];
  const conversationStart = heroDemoBody.indexOf('<div class="conversation">');
  const demoNoteStart = heroDemoBody.indexOf('<p class="demo-note">');

  assert.notEqual(
    conversationStart,
    -1,
    "expected .conversation inside .hero-demo",
  );
  assert.notEqual(demoNoteStart, -1, "expected .demo-note inside .hero-demo");
  assert.ok(
    demoNoteStart > conversationStart,
    "expected .demo-note after .conversation",
  );

  const between = heroDemoBody.slice(conversationStart, demoNoteStart);
  const openDivs = (between.match(/<div\b/g) ?? []).length;
  const closeDivs = (between.match(/<\/div>/g) ?? []).length;
  assert.equal(
    openDivs,
    closeDivs,
    "expected .conversation to close before .demo-note",
  );
});

test("homepage.css keeps .demo-note in normal document flow and allows .hero-demo to shrink", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  const demoNoteBlocks = [
    ...css.matchAll(/\.demo-note\s*\{([^}]*)\}/g),
  ].map((match) => match[1]);

  assert.ok(demoNoteBlocks.length > 0, "expected .demo-note rule in CSS");

  for (const block of demoNoteBlocks) {
    assert.doesNotMatch(
      block,
      /\bposition\s*:\s*absolute\b/,
      ".demo-note must not use position: absolute",
    );
    assert.doesNotMatch(
      block,
      /\btop\s*:/,
      ".demo-note must not use top positioning",
    );
    assert.doesNotMatch(
      block,
      /\bleft\s*:/,
      ".demo-note must not use left positioning",
    );
  }

  assert.match(
    css,
    /[^{}]*\.hero-demo[^{}]*\{[^}]*min-width:\s*0;[^}]*\}/s,
    "expected .hero-demo to define min-width: 0",
  );
});

test("homepage.css hides .skip-link with transform instead of a fixed negative pixel top", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  const skipRuleMatch = css.match(
    /\.skip,\s*\.skip-link\s*\{([^}]*)\}/s,
  );
  assert.ok(skipRuleMatch, "expected .skip, .skip-link rule in homepage.css");

  const skipRule = skipRuleMatch[1];
  assert.doesNotMatch(
    skipRule,
    /\btop\s*:\s*-[0-9.]+px\b/,
    ".skip-link must not hide using a fixed negative pixel top offset",
  );
  assert.match(skipRule, /\btop\s*:\s*0\s*;/, "expected top: 0 on .skip-link");
  assert.match(
    skipRule,
    /\btransform\s*:\s*translateY\(\s*calc\(\s*-100%\s*-\s*1rem\s*\)\s*\)\s*;/,
    "expected transform: translateY(calc(-100% - 1rem)) on .skip-link",
  );

  const skipFocusMatch = css.match(
    /\.skip:focus,\s*\.skip:focus-visible,\s*\.skip-link:focus,\s*\.skip-link:focus-visible\s*\{([^}]*)\}/s,
  );
  assert.ok(
    skipFocusMatch,
    "expected :focus and :focus-visible reveal rule for .skip and .skip-link",
  );

  const skipFocusRule = skipFocusMatch[1];
  assert.match(
    skipFocusRule,
    /\btop\s*:\s*10px\s*;/,
    "expected top: 10px on focused .skip-link",
  );
  assert.match(
    skipFocusRule,
    /\btransform\s*:\s*translateY\(\s*0\s*\)\s*;/,
    "expected transform: translateY(0) on focused .skip-link",
  );
});
