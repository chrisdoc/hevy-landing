import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { securityHeaders } from "../src/worker.ts";

const expectedHeaderNames = [
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "strict-transport-security",
  "permissions-policy",
];

function assertSecurityHeaders(response) {
  for (const [name, value] of Object.entries(securityHeaders)) {
    assert.equal(
      response.headers.get(name),
      value,
      `Expected ${name} to be ${value}`,
    );
  }
  for (const name of expectedHeaderNames) {
    assert.ok(response.headers.get(name), `Expected header ${name} to be set`);
  }
}

function createRequest(path, country) {
  const request = new Request(`https://hevy-mcp.dev${path}`);
  if (country !== undefined) {
    Object.defineProperty(request, "cf", {
      value: { country },
      configurable: true,
    });
  }
  return request;
}

test("applies security headers to HTML responses when recording is disabled", async () => {
  const original = new Response("<html><body><h1>Hello</h1></body></html>", {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
  const env = {
    ASSETS: {
      async fetch() {
        return original;
      },
    },
  };

  for (const country of ["DE", undefined]) {
    const response = await worker.fetch(createRequest("/", country), env);
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/html; charset=utf-8",
    );
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("etag"), null);
    assertSecurityHeaders(response);
    assert.equal(
      original.headers.get("x-frame-options"),
      null,
      "Original response headers must not be mutated",
    );
  }
});

test("applies security headers and injects recorder script for HTML responses when recording is enabled", async (t) => {
  const previousHTMLRewriter = globalThis.HTMLRewriter;
  let capturedSelector = null;
  let appendedContent = null;
  let appendedOptions = null;

  class MockHTMLRewriter {
    on(selector, handlers) {
      capturedSelector = selector;
      this.handlers = handlers;
      return this;
    }

    transform(response) {
      this.handlers.element({
        append(content, options) {
          appendedContent = content;
          appendedOptions = options;
        },
      });
      return new Response(
        `<html><body><h1>Hello</h1>${appendedContent}</body></html>`,
        {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        },
      );
    }
  }

  globalThis.HTMLRewriter = MockHTMLRewriter;
  t.after(() => {
    globalThis.HTMLRewriter = previousHTMLRewriter;
  });

  const env = {
    ASSETS: {
      async fetch() {
        return new Response("<html><body><h1>Hello</h1></body></html>", {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            etag: '"abc123"',
          },
        });
      },
    },
  };

  const response = await worker.fetch(createRequest("/", "US"), env);
  const body = await response.text();

  assert.equal(capturedSelector, "body");
  assert.match(appendedContent, /\basync\b/);
  assert.match(appendedContent, /src="\/recorder-loader\.js"/);
  assert.match(appendedContent, /data-recorder-src="\/recorder\.js"/);
  assert.match(appendedContent, /data-recorder-integrity="sha384-/);
  assert.match(appendedContent, /\bintegrity="sha384-/);
  assert.match(appendedContent, /crossorigin="anonymous"/);
  assert.deepEqual(appendedOptions, { html: true });
  assert.match(body, /src="\/recorder-loader\.js"/);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("etag"), null);
  assertSecurityHeaders(response);
});

test("applies security headers to non-HTML asset responses without invoking HTMLRewriter", async (t) => {
  const previousHTMLRewriter = globalThis.HTMLRewriter;
  let rewriterInvoked = false;

  globalThis.HTMLRewriter = class {
    constructor() {
      rewriterInvoked = true;
    }
  };
  t.after(() => {
    globalThis.HTMLRewriter = previousHTMLRewriter;
  });

  const env = {
    ASSETS: {
      async fetch() {
        return new Response("User-agent: *\nAllow: /\n", {
          status: 200,
          headers: {
            "content-type": "text/plain; charset=utf-8",
          },
        });
      },
    },
  };

  const response = await worker.fetch(createRequest("/robots.txt", "US"), env);
  const body = await response.text();

  assert.equal(rewriterInvoked, false);
  assert.equal(response.status, 200);
  assert.equal(body, "User-agent: *\nAllow: /\n");
  assert.equal(
    response.headers.get("content-type"),
    "text/plain; charset=utf-8",
  );
  assertSecurityHeaders(response);
});

test("preserves 404 status while applying security headers", async () => {
  const env = {
    ASSETS: {
      async fetch() {
        return new Response("<html><body>Not found</body></html>", {
          status: 404,
          statusText: "Not Found",
          headers: {
            "content-type": "text/html; charset=utf-8",
          },
        });
      },
    },
  };

  const response = await worker.fetch(
    createRequest("/nonexistent-security-check", undefined),
    env,
  );

  assert.equal(response.status, 404);
  assert.equal(response.statusText, "Not Found");
  assertSecurityHeaders(response);
});

test("CSP enforces strict directives without unsafe-eval or relaxed frame-ancestors", () => {
  const csp = securityHeaders["Content-Security-Policy"];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /base-uri 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /form-action 'self'/);
  assert.match(csp, /img-src 'self' data:/);
  assert.match(csp, /font-src 'self'/);
  assert.match(csp, /style-src 'self' 'unsafe-inline'/);
  assert.match(csp, /script-src 'self' https:\/\/a\.chrisdoc\.dev/);
  assert.match(csp, /connect-src 'self' https:\/\/a\.chrisdoc\.dev/);
  assert.doesNotMatch(csp, /'unsafe-eval'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
});
