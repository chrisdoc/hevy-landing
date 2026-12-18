import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const wranglerConfigPath = path.join(rootDir, "wrangler.jsonc");
const distDir = path.join(rootDir, "dist");

const ESCAPE_REGEX_CHARACTERS = /[-/\\^$*+?.()|[\]{}]/g;
const MAX_ROUTES_RULES = 100;
const MAX_ROUTES_RULE_LENGTH = 100;

function parseJsonc(source) {
  const withoutComments = source.replace(
    /"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    (match) => (match.startsWith('"') ? match : ""),
  );
  const withoutTrailingCommas = withoutComments.replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(withoutTrailingCommas);
}

function escapeRegex(str) {
  return str.replace(ESCAPE_REGEX_CHARACTERS, "\\$&");
}

function globToRegExp(rule) {
  return new RegExp(`^${rule.split("*").map(escapeRegex).join(".*")}$`);
}

function validateRuleGroup(rules) {
  const seen = new Set();
  for (const rule of rules) {
    assert.ok(
      rule.length <= MAX_ROUTES_RULE_LENGTH,
      `Rule "${rule}" exceeds ${MAX_ROUTES_RULE_LENGTH} characters`,
    );
    assert.equal(
      seen.has(rule),
      false,
      `Rule "${rule}" is duplicated in run_worker_first`,
    );
    if (rule.endsWith("*")) {
      const prefix = rule.slice(0, -1);
      for (const otherRule of rules) {
        if (otherRule !== rule) {
          assert.equal(
            otherRule.startsWith(prefix),
            false,
            `Rule "${rule}" makes "${otherRule}" redundant`,
          );
        }
      }
    }
    seen.add(rule);
  }
}

function parseStaticRouting(rules) {
  assert.ok(
    Array.isArray(rules),
    "assets.run_worker_first must be an array of routing rules, not a boolean",
  );
  assert.ok(
    rules.length > 0 && rules.length <= MAX_ROUTES_RULES,
    `assets.run_worker_first must contain between 1 and ${MAX_ROUTES_RULES} rules`,
  );

  const rawAssetWorkerRules = [];
  const assetWorkerRules = [];
  const userWorkerRules = [];

  for (const rule of rules) {
    assert.equal(typeof rule, "string", "Each routing rule must be a string");
    if (rule.startsWith("!/")) {
      rawAssetWorkerRules.push(rule);
      assetWorkerRules.push(rule.slice(1));
    } else if (rule.startsWith("/")) {
      userWorkerRules.push(rule);
    } else {
      assert.fail(
        `Invalid static routing rule "${rule}": must start with '/' or '!/'`,
      );
    }
  }

  assert.ok(
    userWorkerRules.length > 0,
    "assets.run_worker_first must contain at least one positive rule",
  );

  validateRuleGroup(rawAssetWorkerRules);
  validateRuleGroup(userWorkerRules);

  return {
    assetWorker: assetWorkerRules.map((rule) => ({
      rule,
      regex: globToRegExp(rule),
    })),
    userWorker: userWorkerRules.map((rule) => ({
      rule,
      regex: globToRegExp(rule),
    })),
  };
}

function resolveRouteTarget(pathname, routing) {
  if (routing.assetWorker.some(({ regex }) => regex.test(pathname))) {
    return "asset_worker";
  }
  if (routing.userWorker.some(({ regex }) => regex.test(pathname))) {
    return "user_worker";
  }
  return "default";
}

function ensureDistBuilt() {
  if (!existsSync(distDir)) {
    execFileSync("npm", ["run", "build"], {
      cwd: rootDir,
      env: {
        ...process.env,
        PUBLIC_UMAMI_SCRIPT_URL:
          process.env.PUBLIC_UMAMI_SCRIPT_URL ??
          "https://analytics.example/script.js",
        PUBLIC_UMAMI_WEBSITE_ID:
          process.env.PUBLIC_UMAMI_WEBSITE_ID ?? "test-site-id",
      },
      stdio: "pipe",
    });
  }
}

async function listFilesRecursive(dir, baseDir = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(fullPath, baseDir)));
    } else if (entry.isFile()) {
      const relativePath = path
        .relative(baseDir, fullPath)
        .split(path.sep)
        .join("/");
      files.push(`/${relativePath}`);
    }
  }
  return files.sort();
}

const CLOUDFLARE_CONTROL_FILES = new Set([
  "/_headers",
  "/_redirects",
  "/.assetsignore",
]);

test("wrangler.jsonc routes all non-HTML dist assets to Asset Worker and HTML routes to Worker", async () => {
  ensureDistBuilt();

  const rawConfig = await readFile(wranglerConfigPath, "utf8");
  const config = parseJsonc(rawConfig);

  assert.equal(config.assets?.not_found_handling, "404-page");

  const routing = parseStaticRouting(config.assets?.run_worker_first);
  const distPaths = await listFilesRecursive(distDir);

  assert.ok(distPaths.length > 0, "Expected built files in dist/");

  const htmlPaths = distPaths.filter((p) => p.endsWith(".html"));
  const nonHtmlPaths = distPaths.filter(
    (p) => !p.endsWith(".html") && !CLOUDFLARE_CONTROL_FILES.has(p),
  );

  assert.ok(htmlPaths.length > 0, "Expected HTML files in dist/");
  assert.ok(
    nonHtmlPaths.length > 0,
    "Expected non-HTML static assets in dist/",
  );

  for (const assetPath of nonHtmlPaths) {
    assert.equal(
      resolveRouteTarget(assetPath, routing),
      "asset_worker",
      `Non-HTML asset "${assetPath}" in dist/ must match a negative rule in wrangler.jsonc assets.run_worker_first`,
    );
  }

  const workerHtmlRoutes = [
    "/",
    "/index.html",
    "/404",
    "/404.html",
    "/unknown-route",
    ...htmlPaths,
  ];
  for (const route of new Set(workerHtmlRoutes)) {
    assert.equal(
      resolveRouteTarget(route, routing),
      "user_worker",
      `HTML or fallback route "${route}" must invoke src/worker.ts`,
    );
  }
});
