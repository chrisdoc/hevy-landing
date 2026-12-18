import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

const result = spawnSync(npmCommand, ["run", "build"], {
  cwd: rootDir,
  env: {
    ...process.env,
    PUBLIC_UMAMI_SCRIPT_URL:
      process.env.PUBLIC_UMAMI_SCRIPT_URL ||
      "https://analytics.example/script.js",
    PUBLIC_UMAMI_WEBSITE_ID:
      process.env.PUBLIC_UMAMI_WEBSITE_ID || "test-website-id",
  },
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (result.error) {
  throw result.error;
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
