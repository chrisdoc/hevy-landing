import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const env = {
  ...process.env,
  PUBLIC_UMAMI_SCRIPT_URL:
    process.env.PUBLIC_UMAMI_SCRIPT_URL ||
    "https://analytics.example/script.js",
  PUBLIC_UMAMI_WEBSITE_ID:
    process.env.PUBLIC_UMAMI_WEBSITE_ID || "test-website-id",
};

const npmExecPath = process.env.npm_execpath;
const result =
  npmExecPath && /\.[cm]?js$/i.test(npmExecPath)
    ? spawnSync(process.execPath, [npmExecPath, "run", "build"], {
        cwd: rootDir,
        env,
        stdio: "inherit",
      })
    : spawnSync("npm", ["run", "build"], {
        cwd: rootDir,
        env,
        shell: process.platform === "win32",
        stdio: "inherit",
      });

if (result.error) {
  throw result.error;
}
if (result.signal) {
  process.kill(process.pid, result.signal);
}
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
