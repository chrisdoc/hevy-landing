import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

async function setupCopyHarness({
  label = "Copy",
  ariaLabel = "Copy hosted MCP URL",
  writeText = async () => {},
  labelSpan = null,
} = {}) {
  const timers = new Map();
  let nextTimer = 0;
  let copy;
  const attributes = new Map();
  if (ariaLabel !== null) {
    attributes.set("aria-label", ariaLabel);
  }
  const button = {
    dataset: { copy: "payload" },
    textContent: label,
    querySelector: (selector) =>
      selector === "[data-copy-label]" ? labelSpan : null,
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => {
      attributes.set(name, String(value));
    },
    removeAttribute: (name) => {
      attributes.delete(name);
    },
    addEventListener(_type, handler) {
      copy = handler;
    },
  };
  const targets = new Map([
    ["payload", { textContent: "workout data" }],
    ["copy-status", { textContent: "" }],
  ]);
  const document = {
    querySelectorAll(selector) {
      return selector === '[role="tab"]' ? [] : [button];
    },
    getElementById: (id) => targets.get(id),
    querySelector: () => ({ hidden: true }),
    documentElement: { classList: { add() {} } },
    createRange: () => ({ selectNodeContents() {} }),
  };
  const script = await readFile(
    new URL("../src/scripts/homepage.js", import.meta.url),
    "utf8",
  );

  runInNewContext(script, {
    document,
    navigator: { clipboard: { writeText } },
    clearTimeout: (id) => timers.delete(id),
    setTimeout: (callback) => {
      const id = ++nextTimer;
      timers.set(id, callback);
      return id;
    },
    window: {
      getSelection: () => ({
        removeAllRanges() {},
        addRange() {},
      }),
    },
  });

  return { button, copy, timers };
}

test("repeated copy clicks restore the original button label", async () => {
  const { button, copy, timers } = await setupCopyHarness();

  await copy();
  assert.equal(button.textContent, "Copied!");
  assert.equal(button.getAttribute("aria-label"), null);

  const previousTimer = [...timers.keys()][0];
  await copy();

  assert.equal(button.textContent, "Copied!");
  assert.equal(button.getAttribute("aria-label"), null);
  assert.equal(timers.has(previousTimer), false);
  for (const callback of timers.values()) callback();
  assert.equal(button.textContent, "Copy");
  assert.equal(button.getAttribute("aria-label"), "Copy hosted MCP URL");
});

test("clipboard failure clears aria-label and a successful retry restores it", async () => {
  let shouldFail = true;
  const { button, copy, timers } = await setupCopyHarness({
    label: "Copy prompt ↗",
    ariaLabel: "Copy prompt for first question",
    writeText: async () => {
      if (shouldFail) throw new Error("Clipboard denied");
    },
  });

  await copy();
  assert.equal(button.textContent, "Select & copy");
  assert.equal(button.getAttribute("aria-label"), null);
  assert.equal(timers.size, 0);

  shouldFail = false;
  await copy();
  assert.equal(button.textContent, "Copied!");
  assert.equal(button.getAttribute("aria-label"), null);

  for (const callback of timers.values()) callback();
  assert.equal(button.textContent, "Copy prompt ↗");
  assert.equal(
    button.getAttribute("aria-label"),
    "Copy prompt for first question",
  );
});

test("buttons without an initial aria-label stay without one after reset", async () => {
  const { button, copy, timers } = await setupCopyHarness({ ariaLabel: null });

  await copy();
  assert.equal(button.textContent, "Copied!");
  assert.equal(button.getAttribute("aria-label"), null);

  for (const callback of timers.values()) callback();
  assert.equal(button.textContent, "Copy");
  assert.equal(button.getAttribute("aria-label"), null);
});

test("copy buttons with [data-copy-label] update only the label span so hidden arrows stay intact", async () => {
  let shouldFail = true;
  const labelSpan = { textContent: "Copy prompt" };
  const { button, copy, timers } = await setupCopyHarness({
    label: "Copy prompt ↗",
    ariaLabel: "Copy prompt for first question",
    labelSpan,
    writeText: async () => {
      if (shouldFail) throw new Error("Clipboard denied");
    },
  });

  await copy();
  assert.equal(labelSpan.textContent, "Select & copy");
  assert.equal(button.textContent, "Copy prompt ↗");
  assert.equal(button.getAttribute("aria-label"), null);

  shouldFail = false;
  await copy();
  assert.equal(labelSpan.textContent, "Copied!");
  assert.equal(button.textContent, "Copy prompt ↗");
  assert.equal(button.getAttribute("aria-label"), null);

  for (const callback of timers.values()) callback();
  assert.equal(labelSpan.textContent, "Copy prompt");
  assert.equal(button.textContent, "Copy prompt ↗");
  assert.equal(
    button.getAttribute("aria-label"),
    "Copy prompt for first question",
  );
});
