# Repository Guidelines

## Validation Commands

Before opening or updating a pull request, run the exact same validation sequence enforced by `.github/workflows/ci.yml` using Node 22 (`>=22.23.4`):

```sh
npm ci
npm run check
npm run format:check
PUBLIC_UMAMI_SCRIPT_URL=https://analytics.example/script.js \
PUBLIC_UMAMI_WEBSITE_ID=your-hevy-mcp-dev-website-uuid \
PUBLIC_UMAMI_SCRIPT_INTEGRITY=sha384-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA \
npm run deploy:dry-run
npm test
```

## Pre-Commit Hook

Running `npm install` (or `npm ci`) configures the Husky pre-commit hook via the `prepare` script. Local commits run `.husky/pre-commit`, which executes:

1. `npx lint-staged` — runs `prettier --check` on staged `.astro`, `.ts`, `.js`, `.mjs`, `.css`, `.json`, and `.jsonc` files without auto-rewriting them.
2. `npm run check` — runs `astro check`.

If formatting or type checks fail, fix the issue (for example with `npm run format`) and re-stage before committing.

## Notes

- **Build before tests**: Run `npm run deploy:dry-run` (or `npm run build`) before `npm test` so `dist/` is generated for built-output tests (`test/worker-caching.test.js`, `test/script-integrity.test.js`, `test/font-subsets.test.js`, `test/worker-static-routing.test.js`, and `test/font-preload.test.js`).
- **Placeholder Umami variables**: Production builds validate `PUBLIC_UMAMI_SCRIPT_URL`, `PUBLIC_UMAMI_WEBSITE_ID`, and `PUBLIC_UMAMI_SCRIPT_INTEGRITY` in `src/layouts/BaseLayout.astro`. Use the non-secret placeholder values above (matching `.env.example`) for local and CI dry-run builds. Do not weaken SRI validation rules or commit real secrets.
- **Formatting**: Formatting uses `.prettierrc.json` (which registers `prettier-plugin-astro` for `*.astro` files). If `npm run format:check` fails, run `npm run format` to format `src`, `test`, `astro.config.mjs`, `package.json`, `tsconfig.json`, and `wrangler.jsonc`.
- **Deployments**: Do not run live Cloudflare Workers deployments from CI or pull requests; Cloudflare Workers Builds handles production deploys from `main`.
