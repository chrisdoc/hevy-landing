import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("setup tabs use an unclipped inset focus outline with horizontal padding", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  const focusRuleMatch = css.match(
    /\.tabs\s+button:focus-visible\s*\{([^}]+)\}/,
  );
  assert.ok(
    focusRuleMatch,
    "expected a .tabs button:focus-visible rule in src/styles/homepage.css",
  );

  const focusBody = focusRuleMatch[1];
  assert.match(focusBody, /outline:\s*3px\s+solid\s+#4283d5\s*;/);

  const offsetMatch = focusBody.match(
    /outline-offset:\s*(-?\d+(?:\.\d+)?)px\s*;/,
  );
  assert.ok(
    offsetMatch,
    "expected a px outline-offset on .tabs button:focus-visible",
  );
  assert.ok(
    Number(offsetMatch[1]) <= -4,
    `expected negative inset outline-offset <= -4px, got ${offsetMatch[1]}px`,
  );

  const buttonRuleMatch = css.match(/\.tabs\s+button\s*\{([^}]+)\}/);
  assert.ok(buttonRuleMatch, "expected a .tabs button rule");
  const paddingMatch = buttonRuleMatch[1].match(
    /padding:\s*(\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px\s*;/,
  );
  assert.ok(
    paddingMatch,
    "expected explicit vertical and horizontal padding on .tabs button",
  );
  assert.ok(
    Number(paddingMatch[2]) > Math.abs(Number(offsetMatch[1])),
    `expected horizontal padding (${paddingMatch[2]}px) to exceed inset outline offset (${Math.abs(Number(offsetMatch[1]))}px) so the ring clears the label`,
  );
});

test("setup tabs wrap across rows on narrow viewports without horizontal scroll", async () => {
  const css = await readFile(
    new URL("../src/styles/homepage.css", import.meta.url),
    "utf8",
  );

  const tabsRuleMatch = css.match(/(?:^|\n)\.tabs\s*\{([^}]+)\}/);
  assert.ok(
    tabsRuleMatch,
    "expected a base .tabs rule in src/styles/homepage.css",
  );
  const tabsBody = tabsRuleMatch[1];
  assert.match(tabsBody, /flex-wrap:\s*wrap\s*;/);
  assert.doesNotMatch(tabsBody, /overflow-x:\s*auto\s*;/);
  assert.match(tabsBody, /gap:\s*0\s+8px\s*;/);

  const buttonRuleMatch = css.match(/\.tabs\s+button\s*\{([^}]+)\}/);
  assert.ok(buttonRuleMatch, "expected a .tabs button rule");
  const buttonBody = buttonRuleMatch[1];
  assert.match(buttonBody, /white-space:\s*normal\s*;/);
  assert.doesNotMatch(buttonBody, /white-space:\s*nowrap\s*;/);
  assert.match(buttonBody, /text-align:\s*left\s*;/);
  assert.match(buttonBody, /overflow-wrap:\s*break-word\s*;/);

  const mobileTabsMatch = css.match(
    /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.tabs\s*\{([^}]+)\}/,
  );
  assert.ok(
    mobileTabsMatch,
    "expected a .tabs rule inside @media (max-width: 760px)",
  );
  assert.match(mobileTabsMatch[1], /padding-inline:\s*8px\s*;/);
  assert.match(mobileTabsMatch[1], /gap:\s*0\s+4px\s*;/);

  assert.match(css, /\.tabs\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
});
