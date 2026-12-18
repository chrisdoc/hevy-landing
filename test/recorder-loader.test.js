import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import vm from "node:vm";

const loaderSource = await readFile(
  new URL("../public/recorder-loader.js", import.meta.url),
  "utf8",
);

const DEFAULT_ATTRS = {
  "data-recorder-src": "/recorder.js",
  "data-recorder-integrity":
    "sha384-5g30hWSxsuGkRFIwZI/UlpDESuSxCXWRiSnYzORT6HR8SC3GA8KyAC7zaL+rhRCb",
  "data-host-url": "https://a.chrisdoc.dev",
  "data-website-id": "d71bbc62-a277-4668-943c-3b1f23985f9f",
};

function createFakeElement(tagName) {
  const attrs = new Map();
  return {
    tagName: tagName.toUpperCase(),
    src: "",
    integrity: "",
    crossOrigin: "",
    async: false,
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
  };
}

function flushMicrotasks() {
  return new Promise((resolve) => setImmediate(resolve));
}

function runLoader({
  readyState = "loading",
  attrs = DEFAULT_ATTRS,
  hasCurrentScript = true,
  hasRequestIdleCallback = true,
  hasBody = true,
  fetchImpl,
} = {}) {
  const loadListeners = [];
  const idleCallbacks = [];
  const timeoutCallbacks = [];
  const appendedScripts = [];
  const fetchCalls = [];

  const currentScript = hasCurrentScript
    ? {
        getAttribute(name) {
          return Object.prototype.hasOwnProperty.call(attrs, name)
            ? attrs[name]
            : null;
        },
      }
    : null;

  const document = {
    readyState,
    currentScript,
    body: hasBody
      ? {
          appendChild(node) {
            appendedScripts.push(node);
            return node;
          },
        }
      : null,
    createElement(tagName) {
      return createFakeElement(tagName);
    },
  };

  const window = {
    addEventListener(event, listener, options) {
      if (event === "load") {
        loadListeners.push({ listener, options });
      }
    },
    setTimeout(callback, delay) {
      timeoutCallbacks.push({ callback, delay });
      return timeoutCallbacks.length;
    },
  };

  if (hasRequestIdleCallback) {
    window.requestIdleCallback = (callback, options) => {
      idleCallbacks.push({ callback, options });
      return idleCallbacks.length;
    };
  }

  const fetch = async (url, init) => {
    fetchCalls.push({ url, init });
    if (fetchImpl) {
      return fetchImpl(url, init);
    }
    return {
      ok: true,
      async json() {
        return { enabled: true, replayEnabled: true, heatmapEnabled: false };
      },
    };
  };

  const context = vm.createContext({ window, document, fetch });
  vm.runInContext(loaderSource, context);

  return {
    document,
    loadListeners,
    idleCallbacks,
    timeoutCallbacks,
    appendedScripts,
    fetchCalls,
    fireLoad() {
      document.readyState = "complete";
      const listeners = loadListeners.splice(0, loadListeners.length);
      for (const { listener } of listeners) {
        listener();
      }
    },
    runIdleCallbacks() {
      const callbacks = idleCallbacks.splice(0, idleCallbacks.length);
      for (const { callback } of callbacks) {
        callback({ didTimeout: false, timeRemaining: () => 50 });
      }
    },
    runTimeouts() {
      const callbacks = timeoutCallbacks.splice(0, timeoutCallbacks.length);
      for (const { callback } of callbacks) {
        callback();
      }
    },
  };
}

describe("public/recorder-loader.js", () => {
  test("defers config fetch until window load and requestIdleCallback, then injects recorder script when enabled", async () => {
    const env = runLoader({
      readyState: "interactive",
      fetchImpl: async () => ({
        ok: true,
        async json() {
          return {
            enabled: true,
            replayEnabled: true,
            heatmapEnabled: false,
            sampleRate: 0,
            heatmapSampleRate: 0,
          };
        },
      }),
    });

    assert.equal(env.fetchCalls.length, 0);
    assert.equal(env.idleCallbacks.length, 0);
    assert.equal(env.loadListeners.length, 1);
    assert.equal(env.loadListeners[0].options?.once, true);

    env.fireLoad();
    assert.equal(env.fetchCalls.length, 0);
    assert.equal(env.idleCallbacks.length, 1);

    env.runIdleCallbacks();
    await flushMicrotasks();

    assert.equal(env.fetchCalls.length, 1);
    assert.equal(
      env.fetchCalls[0].url,
      "https://a.chrisdoc.dev/api/websites/d71bbc62-a277-4668-943c-3b1f23985f9f/recorder",
    );
    assert.equal(env.fetchCalls[0].init?.credentials, "omit");

    assert.equal(env.appendedScripts.length, 1);
    const script = env.appendedScripts[0];
    assert.equal(script.tagName, "SCRIPT");
    assert.equal(script.src, DEFAULT_ATTRS["data-recorder-src"]);
    assert.equal(script.integrity, DEFAULT_ATTRS["data-recorder-integrity"]);
    assert.equal(script.crossOrigin, "anonymous");
    assert.equal(script.async, true);
    assert.equal(
      script.getAttribute("data-host-url"),
      DEFAULT_ATTRS["data-host-url"],
    );
    assert.equal(
      script.getAttribute("data-website-id"),
      DEFAULT_ATTRS["data-website-id"],
    );
  });

  test("schedules immediately via requestIdleCallback when document.readyState is already complete", async () => {
    const env = runLoader({
      readyState: "complete",
      fetchImpl: async () => ({
        ok: true,
        async json() {
          return { enabled: true, replayEnabled: false, heatmapEnabled: true };
        },
      }),
    });

    assert.equal(env.loadListeners.length, 0);
    assert.equal(env.idleCallbacks.length, 1);
    assert.equal(env.fetchCalls.length, 0);

    env.runIdleCallbacks();
    await flushMicrotasks();

    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.appendedScripts.length, 1);
  });

  test("falls back to setTimeout when requestIdleCallback is unavailable", async () => {
    const env = runLoader({
      readyState: "complete",
      hasRequestIdleCallback: false,
      fetchImpl: async () => ({
        ok: true,
        async json() {
          return { enabled: true, replayEnabled: true, heatmapEnabled: true };
        },
      }),
    });

    assert.equal(env.idleCallbacks.length, 0);
    assert.equal(env.timeoutCallbacks.length, 1);
    assert.equal(env.fetchCalls.length, 0);

    env.runTimeouts();
    await flushMicrotasks();

    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.appendedScripts.length, 1);
  });

  test("strips trailing slash from data-host-url when building config URL", async () => {
    const env = runLoader({
      readyState: "complete",
      attrs: {
        ...DEFAULT_ATTRS,
        "data-host-url": "https://a.chrisdoc.dev/",
      },
    });

    env.runIdleCallbacks();
    await flushMicrotasks();

    assert.equal(
      env.fetchCalls[0].url,
      "https://a.chrisdoc.dev/api/websites/d71bbc62-a277-4668-943c-3b1f23985f9f/recorder",
    );
  });

  test("exits early without injecting recorder.js when recording is disabled or both features are off", async () => {
    for (const payload of [
      { enabled: false, replayEnabled: true, heatmapEnabled: true },
      { enabled: true, replayEnabled: false, heatmapEnabled: false },
      null,
    ]) {
      const env = runLoader({
        readyState: "complete",
        fetchImpl: async () => ({
          ok: true,
          async json() {
            return payload;
          },
        }),
      });

      env.runIdleCallbacks();
      await flushMicrotasks();

      assert.equal(env.fetchCalls.length, 1);
      assert.equal(env.appendedScripts.length, 0);
    }
  });

  test("fails silently when config fetch rejects, returns non-OK status, or returns non-JSON", async () => {
    const failingFetchImpls = [
      async () => {
        throw new Error("Network blocked");
      },
      async () => ({
        ok: false,
        status: 503,
        async json() {
          throw new Error("should not parse");
        },
      }),
      async () => ({
        ok: true,
        async json() {
          throw new SyntaxError("Unexpected token < in JSON");
        },
      }),
    ];

    for (const fetchImpl of failingFetchImpls) {
      const env = runLoader({ readyState: "complete", fetchImpl });
      env.runIdleCallbacks();
      await flushMicrotasks();

      assert.equal(env.fetchCalls.length, 1);
      assert.equal(env.appendedScripts.length, 0);
    }
  });

  test("exits early when document.currentScript or required attributes are missing", () => {
    const noCurrentScript = runLoader({
      readyState: "complete",
      hasCurrentScript: false,
    });
    assert.equal(noCurrentScript.idleCallbacks.length, 0);
    assert.equal(noCurrentScript.loadListeners.length, 0);

    for (const missingAttr of Object.keys(DEFAULT_ATTRS)) {
      const attrs = { ...DEFAULT_ATTRS };
      delete attrs[missingAttr];
      const env = runLoader({ readyState: "complete", attrs });
      assert.equal(env.idleCallbacks.length, 0);
      assert.equal(env.loadListeners.length, 0);
    }
  });
});
