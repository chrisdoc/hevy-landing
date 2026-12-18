import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

function createTextNode(text) {
  return {
    nodeType: 3,
    textContent: text,
    cloneNode() {
      return createTextNode(this.textContent);
    },
  };
}

function createElementNode(tagName, attributes = {}, children = []) {
  const attrs = new Map(Object.entries(attributes));
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    childNodes: children,
    get textContent() {
      return this.childNodes.map((child) => child.textContent).join("");
    },
    set textContent(value) {
      this.childNodes = [createTextNode(String(value))];
    },
    getAttribute(name) {
      return attrs.get(name) ?? null;
    },
    cloneNode(deep = false) {
      const clonedChildren = deep
        ? this.childNodes.map((child) => child.cloneNode(true))
        : [];
      return createElementNode(
        tagName,
        Object.fromEntries(attrs),
        clonedChildren,
      );
    },
  };
  return node;
}

function createMockButton({
  targetId = "payload",
  label = "Copy",
  childNodes = null,
  ariaLabel = "Copy hosted MCP URL",
  copyLabel = undefined,
} = {}) {
  const attributes = new Map();
  if (ariaLabel !== null) {
    attributes.set("aria-label", ariaLabel);
  }
  const dataset = { copy: targetId };
  if (copyLabel !== undefined) {
    dataset.copyLabel = copyLabel;
  }

  let nodes = childNodes
    ? childNodes.map((node) => node.cloneNode(true))
    : [createTextNode(label)];
  let clickHandler;

  const button = {
    dataset,
    get childNodes() {
      return nodes;
    },
    get textContent() {
      return nodes.map((node) => node.textContent).join("");
    },
    set textContent(value) {
      nodes = [createTextNode(String(value))];
    },
    querySelector(selector) {
      if (selector !== "[data-copy-label]") return null;
      return (
        nodes.find(
          (node) =>
            node.nodeType === 1 &&
            node.getAttribute("data-copy-label") !== null,
        ) ?? null
      );
    },
    replaceChildren(...nextNodes) {
      nodes = nextNodes.map((node) =>
        typeof node === "string" ? createTextNode(node) : node,
      );
    },
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => {
      attributes.set(name, String(value));
    },
    removeAttribute: (name) => {
      attributes.delete(name);
    },
    addEventListener(type, handler) {
      if (type === "click") {
        clickHandler = handler;
      }
    },
  };

  return {
    button,
    click: () => clickHandler(),
  };
}

async function setupCopyHarness({
  buttons = [{}],
  targets = [["payload", "workout data"]],
  writeText = async () => {},
  useRaf = true,
} = {}) {
  const timers = new Map();
  const frames = new Map();
  let nextTimer = 0;
  let nextFrame = 0;

  const entries = buttons.map((config) => createMockButton(config));
  const statusHistory = [];
  let statusText = "";
  const statusEl = {
    get textContent() {
      return statusText;
    },
    set textContent(value) {
      statusText = String(value);
      statusHistory.push(statusText);
    },
  };

  const targetMap = new Map(
    targets.map(([id, textContent]) => [id, { textContent }]),
  );
  targetMap.set("copy-status", statusEl);

  const document = {
    querySelectorAll(selector) {
      return selector === '[role="tab"]'
        ? []
        : entries.map((entry) => entry.button);
    },
    getElementById: (id) => targetMap.get(id),
    querySelector: () => ({ hidden: true }),
    documentElement: { classList: { add() {} } },
    createRange: () => ({ selectNodeContents() {} }),
  };

  const script = await readFile(
    new URL("../src/scripts/homepage.js", import.meta.url),
    "utf8",
  );

  const context = {
    document,
    navigator: { clipboard: { writeText } },
    clearTimeout: (id) => timers.delete(id),
    setTimeout: (callback, delay) => {
      const id = ++nextTimer;
      timers.set(id, { callback, delay });
      return id;
    },
    window: {
      getSelection: () => ({
        removeAllRanges() {},
        addRange() {},
      }),
    },
  };

  if (useRaf) {
    context.requestAnimationFrame = (callback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    };
    context.cancelAnimationFrame = (id) => {
      frames.delete(id);
    };
  }

  runInNewContext(script, context);

  function flushFrames() {
    const pending = [...frames.entries()];
    frames.clear();
    for (const [, callback] of pending) {
      callback();
    }
  }

  function flushTimers(delayFilter = null) {
    const pending = [...timers.entries()].filter(
      ([, entry]) => delayFilter === null || entry.delay === delayFilter,
    );
    for (const [id, entry] of pending) {
      if (timers.has(id)) {
        timers.delete(id);
        entry.callback();
      }
    }
  }

  return {
    button: entries[0].button,
    copy: entries[0].click,
    buttons: entries.map((entry) => entry.button),
    clicks: entries.map((entry) => entry.click),
    status: statusEl,
    statusHistory,
    timers,
    frames,
    flushFrames,
    flushTimers,
  };
}

test("repeated copy clicks clear #copy-status before re-announcing and reset after 1800ms", async () => {
  const {
    button,
    copy,
    status,
    statusHistory,
    timers,
    frames,
    flushFrames,
    flushTimers,
  } = await setupCopyHarness();

  await copy();
  assert.equal(button.textContent, "Copied!");
  assert.equal(button.getAttribute("aria-label"), null);
  assert.equal(status.textContent, "");
  assert.equal(frames.size, 1);

  flushFrames();
  assert.equal(status.textContent, "Hosted MCP URL copied to clipboard.");

  const firstResetTimers = [...timers.keys()];
  assert.equal(firstResetTimers.length, 2);

  await copy();
  assert.equal(button.textContent, "Copied!");
  assert.equal(button.getAttribute("aria-label"), null);
  assert.equal(status.textContent, "");
  for (const id of firstResetTimers) {
    assert.equal(timers.has(id), false);
  }

  flushFrames();
  assert.equal(status.textContent, "Hosted MCP URL copied to clipboard.");
  assert.deepEqual(statusHistory, [
    "",
    "Hosted MCP URL copied to clipboard.",
    "",
    "Hosted MCP URL copied to clipboard.",
  ]);

  flushTimers(1800);
  assert.equal(button.textContent, "Copy");
  assert.equal(button.getAttribute("aria-label"), "Copy hosted MCP URL");
  assert.equal(status.textContent, "");
});

test("derives contextual messages from data-copy-label and falls back when unlabeled", async () => {
  const { clicks, status, flushFrames, flushTimers } = await setupCopyHarness({
    buttons: [
      {
        targetId: "claude-url",
        ariaLabel: "Copy hosted MCP URL",
        copyLabel: "Hosted MCP URL",
      },
      {
        targetId: "plain",
        ariaLabel: null,
      },
    ],
    targets: [
      ["claude-url", "https://mcp.hevy-mcp.dev/mcp"],
      ["plain", "plain payload"],
    ],
  });

  await clicks[0]();
  flushFrames();
  assert.equal(status.textContent, "Hosted MCP URL copied to clipboard.");

  flushTimers(1800);
  assert.equal(status.textContent, "");

  await clicks[1]();
  flushFrames();
  assert.equal(status.textContent, "Copied to clipboard.");

  flushTimers(1800);
  assert.equal(status.textContent, "");
});

test("rapid clicks across two buttons cancel only the shared status clear timer", async () => {
  const { buttons, clicks, status, timers, flushFrames } =
    await setupCopyHarness({
      buttons: [
        {
          targetId: "claude-url",
          label: "Copy",
          ariaLabel: "Copy hosted MCP URL",
          copyLabel: "Hosted MCP URL",
        },
        {
          targetId: "first-prompt",
          label: "Copy prompt",
          ariaLabel: "Copy prompt for first question",
          copyLabel: "Prompt for first question",
        },
      ],
      targets: [
        ["claude-url", "https://mcp.hevy-mcp.dev/mcp"],
        ["first-prompt", "Give me a training summary for the last four weeks."],
      ],
    });

  await clicks[0]();
  flushFrames();
  assert.equal(status.textContent, "Hosted MCP URL copied to clipboard.");
  const [firstButtonTimerId, firstStatusTimerId] = [...timers.keys()];

  await clicks[1]();
  assert.equal(timers.has(firstButtonTimerId), true);
  assert.equal(timers.has(firstStatusTimerId), false);
  flushFrames();
  assert.equal(
    status.textContent,
    "Prompt for first question copied to clipboard.",
  );

  // First button's reset timer fires without erasing the second button's announcement.
  const firstButtonTimer = timers.get(firstButtonTimerId);
  timers.delete(firstButtonTimerId);
  firstButtonTimer.callback();

  assert.equal(buttons[0].textContent, "Copy");
  assert.equal(buttons[0].getAttribute("aria-label"), "Copy hosted MCP URL");
  assert.equal(buttons[1].textContent, "Copied!");
  assert.equal(
    status.textContent,
    "Prompt for first question copied to clipboard.",
  );

  // Remaining timers reset the second button and clear #copy-status.
  for (const [id, entry] of [...timers.entries()]) {
    timers.delete(id);
    entry.callback();
  }
  assert.equal(buttons[1].textContent, "Copy prompt");
  assert.equal(
    buttons[1].getAttribute("aria-label"),
    "Copy prompt for first question",
  );
  assert.equal(status.textContent, "");
});

test("preserves .copy-prompt child markup across consecutive copies", async () => {
  const arrowSpan = createElementNode("span", { "aria-hidden": "true" }, [
    createTextNode("↗"),
  ]);
  const { button, copy, flushFrames, flushTimers } = await setupCopyHarness({
    buttons: [
      {
        targetId: "first-prompt",
        childNodes: [createTextNode("Copy prompt "), arrowSpan],
        ariaLabel: "Copy prompt for first question",
        copyLabel: "Prompt for first question",
      },
    ],
    targets: [
      ["first-prompt", "Give me a training summary for the last four weeks."],
    ],
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    await copy();
    assert.equal(button.textContent, "Copied!");
    flushFrames();
    flushTimers(1800);

    assert.equal(button.textContent, "Copy prompt ↗");
    assert.equal(button.childNodes.length, 2);
    assert.equal(button.childNodes[0].textContent, "Copy prompt ");
    assert.equal(button.childNodes[1].tagName, "SPAN");
    assert.equal(button.childNodes[1].getAttribute("aria-hidden"), "true");
    assert.equal(button.childNodes[1].textContent, "↗");
    assert.equal(
      button.getAttribute("aria-label"),
      "Copy prompt for first question",
    );
  }
});

test("clipboard fallback announces status and restores child nodes, aria-label, and #copy-status", async () => {
  const arrowSpan = createElementNode("span", { "aria-hidden": "true" }, [
    createTextNode("↗"),
  ]);
  const { button, copy, status, flushFrames, flushTimers } =
    await setupCopyHarness({
      buttons: [
        {
          targetId: "first-prompt",
          childNodes: [createTextNode("Copy prompt "), arrowSpan],
          ariaLabel: "Copy prompt for first question",
          copyLabel: "Prompt for first question",
        },
      ],
      targets: [
        ["first-prompt", "Give me a training summary for the last four weeks."],
      ],
      writeText: async () => {
        throw new Error("Clipboard denied");
      },
    });

  await copy();
  assert.equal(button.textContent, "Select & copy");
  assert.equal(button.getAttribute("aria-label"), null);
  assert.equal(status.textContent, "");

  flushFrames();
  assert.equal(
    status.textContent,
    "Clipboard unavailable. Text selected; use your device’s copy command.",
  );

  flushTimers(1800);
  assert.equal(button.textContent, "Copy prompt ↗");
  assert.equal(button.childNodes.length, 2);
  assert.equal(button.childNodes[1].tagName, "SPAN");
  assert.equal(button.childNodes[1].getAttribute("aria-hidden"), "true");
  assert.equal(
    button.getAttribute("aria-label"),
    "Copy prompt for first question",
  );
  assert.equal(status.textContent, "");
});

test("buttons without an initial aria-label stay without one after reset", async () => {
  let shouldFail = false;
  const { button, copy, flushFrames, flushTimers } = await setupCopyHarness({
    buttons: [{ ariaLabel: null }],
    writeText: async () => {
      if (shouldFail) throw new Error("Clipboard denied");
    },
  });

  await copy();
  assert.equal(button.textContent, "Copied!");
  assert.equal(button.getAttribute("aria-label"), null);
  flushFrames();
  flushTimers(1800);
  assert.equal(button.textContent, "Copy");
  assert.equal(button.getAttribute("aria-label"), null);

  shouldFail = true;
  await copy();
  assert.equal(button.textContent, "Select & copy");
  assert.equal(button.getAttribute("aria-label"), null);
  flushFrames();
  flushTimers(1800);
  assert.equal(button.textContent, "Copy");
  assert.equal(button.getAttribute("aria-label"), null);
});

test("falls back to setTimeout when requestAnimationFrame is unavailable", async () => {
  const { copy, status, flushTimers } = await setupCopyHarness({
    useRaf: false,
  });

  await copy();
  assert.equal(status.textContent, "");

  flushTimers(0);
  assert.equal(status.textContent, "Hosted MCP URL copied to clipboard.");

  flushTimers(1800);
  assert.equal(status.textContent, "");
});

test("copy buttons with [data-copy-label] update only the label span so hidden arrows stay intact", async () => {
  let shouldFail = true;
  const labelSpan = createElementNode("span", { "data-copy-label": "" }, [
    createTextNode("Copy prompt"),
  ]);
  const arrowSpan = createElementNode("span", { "aria-hidden": "true" }, [
    createTextNode("↗"),
  ]);
  const { button, copy, flushFrames, flushTimers } = await setupCopyHarness({
    buttons: [
      {
        targetId: "first-prompt",
        childNodes: [labelSpan, createTextNode(" "), arrowSpan],
        ariaLabel: "Copy prompt for first question",
      },
    ],
    targets: [["first-prompt", "prompt"]],
    writeText: async () => {
      if (shouldFail) throw new Error("Clipboard denied");
    },
  });

  await copy();
  assert.equal(button.textContent, "Select & copy ↗");
  assert.equal(button.getAttribute("aria-label"), null);

  shouldFail = false;
  await copy();
  assert.equal(button.textContent, "Copied! ↗");

  flushFrames();
  flushTimers(1800);
  assert.equal(button.textContent, "Copy prompt ↗");
  assert.equal(button.childNodes[2].getAttribute("aria-hidden"), "true");
  assert.equal(
    button.getAttribute("aria-label"),
    "Copy prompt for first question",
  );

  await copy();
  assert.equal(button.textContent, "Copied! ↗");
});
