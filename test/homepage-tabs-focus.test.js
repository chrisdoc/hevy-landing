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
