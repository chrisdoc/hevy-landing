import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";

const scriptTagRegex = /<script\b([^>]*)>/gi;
const srcAttrRegex = /(?<![-\w])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const integrityAttrRegex =
  /(?<![-\w])integrity\s*=\s*(?:"(sha(?:256|384|512)-[A-Za-z0-9+/]+=*)"|'(sha(?:256|384|512)-[A-Za-z0-9+/]+=*)'|(sha(?:256|384|512)-[A-Za-z0-9+/]+=*))/;
const crossoriginAttrRegex =
  /(?<![-\w])crossorigin(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i;
const deferAttrRegex = /(?<![-\w])defer(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i;
const asyncAttrRegex = /(?<![-\w])async(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i;
const moduleTypeRegex = /(?<![-\w])type\s*=\s*(?:"module"|'module'|module(?=\s|$))/i;

function extractScriptTags(html) {
  const tags = [];
  scriptTagRegex.lastIndex = 0;
  let match;
  while ((match = scriptTagRegex.exec(html)) !== null) {
    const attrs = match[1];
    const srcMatch = attrs.match(srcAttrRegex);
    const src = srcMatch
      ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? "")
      : "";
    const integrityMatch = attrs.match(integrityAttrRegex);
    const integrity = integrityMatch
      ? (integrityMatch[1] ?? integrityMatch[2] ?? integrityMatch[3] ?? "")
      : "";
    tags.push({
      attrs,
      src,
      isExternal: /^(https?:)?\/\//i.test(src),
      integrity,
      hasCrossorigin: crossoriginAttrRegex.test(attrs),
      hasDefer: deferAttrRegex.test(attrs),
      hasAsync: asyncAttrRegex.test(attrs),
      isModule: moduleTypeRegex.test(attrs),
      index: match.index,
    });
  }
  return tags;
}

function assertExternalScriptsHaveSri(html, sourceName) {
  const tags = extractScriptTags(html);
  for (const tag of tags) {
    if (!tag.isExternal) continue;
    assert.ok(
      tag.integrity,
      `${sourceName}: external script "${tag.src}" is missing a valid sha256/sha384/sha512 integrity attribute`,
    );
    assert.ok(
      tag.hasCrossorigin,
      `${sourceName}: external script "${tag.src}" is missing a crossorigin attribute`,
    );
  }
  return tags;
}

class MockHTMLRewriter {
  #handlers = [];

  on(selector, handler) {
    this.#handlers.push({ selector, handler });
    return this;
  }

  transform(response) {
    const handlers = this.#handlers;
    const headers = new Headers(response.headers);
    const bodyPromise = response.text().then((html) => {
      let result = html;
      for (const { selector, handler } of handlers) {
        if (selector === "body") {
          const appended = [];
          handler.element({
            append(content) {
              appended.push(content);
            },
          });
          result = result.replace("</body>", `${appended.join("")}</body>`);
        }
      }
      return result;
    });

    const stream = new ReadableStream({
      async start(controller) {
        const html = await bodyPromise;
        controller.enqueue(new TextEncoder().encode(html));
        controller.close();
      },
    });

    return new Response(stream, {
      headers,
      status: response.status,
      statusText: response.statusText,
    });
  }
}

test("worker injects pinned recorder loader script with matching SHA-384 integrity for both scripts and crossorigin", async () => {
  const previousRewriter = globalThis.HTMLRewriter;
  globalThis.HTMLRewriter = MockHTMLRewriter;

  try {
    const { default: worker } = await import("../src/worker.ts");
    const loaderBytes = await readFile(
      new URL("../public/recorder-loader.js", import.meta.url),
    );
    const expectedLoaderIntegrity = `sha384-${createHash("sha384").update(loaderBytes).digest("base64")}`;
    const recorderBytes = await readFile(
      new URL("../public/recorder.js", import.meta.url),
    );
    const expectedRecorderIntegrity = `sha384-${createHash("sha384").update(recorderBytes).digest("base64")}`;

    const baseHtml = "<!doctype html><html><body><h1>Hello</h1></body></html>";
    const env = {
      ASSETS: {
        async fetch() {
          return new Response(baseHtml, {
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        },
      },
    };

    const allowedRequest = new Request("https://hevy-mcp.dev/");
    allowedRequest.cf = { country: "US" };
    const allowedResponse = await worker.fetch(allowedRequest, env);
    const allowedHtml = await allowedResponse.text();

    const tags = assertExternalScriptsHaveSri(allowedHtml, "worker GET / (US)");
    const loaderTag = tags.find((tag) => tag.src === "/recorder-loader.js");
    assert.ok(
      loaderTag,
      "expected worker to inject /recorder-loader.js for US",
    );
    assert.equal(
      tags.find((tag) => tag.src === "/recorder.js"),
      undefined,
      "worker must not eagerly inject /recorder.js directly",
    );
    assert.equal(loaderTag.integrity, expectedLoaderIntegrity);
    assert.equal(loaderTag.hasCrossorigin, true);
    assert.match(loaderTag.attrs, /\basync\b/);
    assert.match(loaderTag.attrs, /\bcrossorigin="anonymous"/);
    assert.match(
      loaderTag.attrs,
      /\bdata-host-url="https:\/\/a\.chrisdoc\.dev"/,
    );
    assert.match(
      loaderTag.attrs,
      /\bdata-website-id="d71bbc62-a277-4668-943c-3b1f23985f9f"/,
    );
    assert.match(loaderTag.attrs, /\bdata-recorder-src="\/recorder\.js"/);
    const recorderIntegrityMatch = loaderTag.attrs.match(
      /\bdata-recorder-integrity="([^"]+)"/,
    );
    assert.equal(recorderIntegrityMatch?.[1], expectedRecorderIntegrity);

    const euRequest = new Request("https://hevy-mcp.dev/");
    euRequest.cf = { country: "DE" };
    const euHtml = await (await worker.fetch(euRequest, env)).text();
    assert.equal(euHtml, baseHtml);

    const unknownCountryRequest = new Request("https://hevy-mcp.dev/");
    const unknownHtml = await (
      await worker.fetch(unknownCountryRequest, env)
    ).text();
    assert.equal(unknownHtml, baseHtml);
  } finally {
    globalThis.HTMLRewriter = previousRewriter;
  }
});

function assertExternalScriptsAreNonBlocking(tags, sourceName) {
  for (const tag of tags) {
    if (!tag.isExternal) continue;
    assert.ok(
      tag.hasDefer || tag.hasAsync,
      `${sourceName}: external script "${tag.src}" is missing defer or async`,
    );
  }
}

test("worker source and BaseLayout.astro have no unverified external script tags", async () => {
  const workerSource = await readFile(
    new URL("../src/worker.ts", import.meta.url),
    "utf8",
  );
  assertExternalScriptsHaveSri(workerSource, "src/worker.ts");

  const baseLayoutSource = await readFile(
    new URL("../src/layouts/BaseLayout.astro", import.meta.url),
    "utf8",
  );
  const baseLayoutTags = assertExternalScriptsHaveSri(
    baseLayoutSource,
    "src/layouts/BaseLayout.astro",
  );
  assertExternalScriptsAreNonBlocking(
    baseLayoutTags,
    "src/layouts/BaseLayout.astro",
  );
  assert.match(baseLayoutSource, /PUBLIC_UMAMI_SCRIPT_INTEGRITY/);
  assert.match(baseLayoutSource, /integrity=\{umamiScriptIntegrity\}/);
  assert.match(
    baseLayoutSource,
    /umamiScriptUrl\s*&&\s*umamiWebsiteId\s*&&\s*umamiScriptIntegrity/,
  );
});

test("rendered dist/index.html has integrity and crossorigin on every external script", async () => {
  const distIndexUrl = new URL("../dist/index.html", import.meta.url);
  let exists = true;
  try {
    await access(distIndexUrl);
  } catch {
    exists = false;
  }

  if (!exists) {
    return;
  }

  const html = await readFile(distIndexUrl, "utf8");
  const tags = assertExternalScriptsHaveSri(html, "dist/index.html");
  assertExternalScriptsAreNonBlocking(tags, "dist/index.html");
  const externalTags = tags.filter((tag) => tag.isExternal);
  assert.ok(
    externalTags.length > 0,
    "expected at least one external script tag in dist/index.html",
  );

  const amplitudeTag = externalTags.find((tag) =>
    tag.src.startsWith("https://cdn.eu.amplitude.com/script/"),
  );
  assert.ok(
    amplitudeTag,
    "expected Amplitude external script tag in dist/index.html",
  );
  assert.equal(
    amplitudeTag.hasDefer,
    true,
    "expected Amplitude script tag in dist/index.html to use defer",
  );
  assert.equal(
    amplitudeTag.hasAsync,
    false,
    "expected Amplitude script tag in dist/index.html not to use async",
  );

  const baseLayoutModuleTag = tags.find(
    (tag) => tag.isModule && /\/_astro\/BaseLayout\./.test(tag.src),
  );
  assert.ok(
    baseLayoutModuleTag,
    "expected compiled BaseLayout module script tag in dist/index.html",
  );
  assert.ok(
    amplitudeTag.index < baseLayoutModuleTag.index,
    "expected Amplitude script tag to appear before the compiled BaseLayout module script in dist/index.html",
  );
});
