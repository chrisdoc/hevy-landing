import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { unstable_startWorker } from "wrangler";
import { canRecord } from "../src/worker.ts";

function createRequest(country, includeCf = true) {
  const request = new Request("https://hevy-mcp.dev/");
  if (includeCf) {
    Object.defineProperty(request, "cf", {
      value: { country },
      configurable: true,
    });
  }
  return request;
}

describe("canRecord country code validation", () => {
  test("allows valid known non-consent-required ISO 3166-1 alpha-2 codes", () => {
    for (const country of ["US", "CA", "JP", "us", " us "]) {
      assert.equal(
        canRecord(createRequest(country)),
        true,
        `Expected canRecord to allow country=${JSON.stringify(country)}`,
      );
    }
  });

  test("blocks consent-required countries regardless of case or whitespace", () => {
    for (const country of [
      "DE",
      "GB",
      "CH",
      "XI",
      "de",
      "gb",
      "ch",
      "xi",
      " de ",
    ]) {
      assert.equal(
        canRecord(createRequest(country)),
        false,
        `Expected canRecord to block country=${JSON.stringify(country)}`,
      );
    }
  });

  test("blocks Cloudflare sentinel codes XX and T1", () => {
    for (const country of ["XX", "xx", " XX ", "T1", "t1", " T1 "]) {
      assert.equal(
        canRecord(createRequest(country)),
        false,
        `Expected canRecord to block sentinel code=${JSON.stringify(country)}`,
      );
    }
  });

  test("fails closed for missing, empty, or malformed country values", () => {
    for (const country of [
      "",
      "   ",
      "U",
      "USA",
      "12",
      "U1",
      "D-E",
      null,
      undefined,
    ]) {
      assert.equal(
        canRecord(createRequest(country)),
        false,
        `Expected canRecord to reject invalid country=${JSON.stringify(country)}`,
      );
    }

    assert.equal(
      canRecord(createRequest(undefined, false)),
      false,
      "Expected canRecord to reject request without cf metadata",
    );
  });
});

describe("worker recorder injection country validation (Miniflare)", () => {
  let worker;
  let tempAssetsDir;

  before(async () => {
    tempAssetsDir = await mkdtemp(join(tmpdir(), "hevy-landing-country-"));
    const tempConfigPath = join(tempAssetsDir, "wrangler.jsonc");
    await writeFile(
      join(tempAssetsDir, "index.html"),
      "<!doctype html><html><body><h1>Hevy MCP</h1></body></html>",
    );
    await writeFile(
      tempConfigPath,
      JSON.stringify({
        name: "hevy-landing-country-test",
        compatibility_date: "2026-07-20",
        main: resolve("src/worker.ts"),
        assets: {
          directory: tempAssetsDir,
          binding: "ASSETS",
          run_worker_first: true,
        },
      }),
    );

    worker = await unstable_startWorker({
      config: tempConfigPath,
      dev: { server: { port: 0 }, inspector: false, persist: false },
    });
  });

  after(async () => {
    await worker?.dispose();
    if (tempAssetsDir) {
      await rm(tempAssetsDir, { recursive: true, force: true });
    }
  });

  test("does not inject recorder.js for XX, T1, empty, malformed, or consent-required countries", async () => {
    const blockedCountries = [
      "XX",
      "xx",
      "T1",
      "t1",
      "",
      "   ",
      "DE",
      "de",
      "GB",
      "CH",
      "XI",
      "USA",
      null,
    ];

    for (const country of blockedCountries) {
      const res = await worker.fetch("https://hevy-mcp.dev/", {
        cf: { country },
      });
      const body = await res.text();
      assert.equal(res.status, 200);
      assert.ok(
        !body.includes("recorder.js"),
        `Expected recorder.js not to be injected for country=${JSON.stringify(country)}`,
      );
    }
  });

  test("injects recorder.js for valid non-consent-required countries such as US", async () => {
    const res = await worker.fetch("https://hevy-mcp.dev/", {
      cf: { country: "US" },
    });
    const body = await res.text();
    assert.equal(res.status, 200);
    assert.ok(
      body.includes('src="/recorder.js"'),
      "Expected recorder.js to be injected for country=US",
    );
  });
});
