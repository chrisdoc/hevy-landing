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

## Notes

- **Build before tests**: `npm test` automatically runs `pretest` (`scripts/pretest-build.mjs`) to build `dist/` once with fallback test values for `PUBLIC_UMAMI_SCRIPT_URL` and `PUBLIC_UMAMI_WEBSITE_ID` (preserving any values already set in the environment) before executing `node --test` in parallel against the built output (`test/worker-caching.test.js`, `test/script-integrity.test.js`, `test/font-subsets.test.js`, `test/worker-static-routing.test.js`, and `test/font-preload.test.js`).
- **Running single test files**: Running a test file directly with `node --test <file>` bypasses npm's `pretest` hook. Tests that inspect built output under `dist/` assert that those artifacts exist and will fail if `dist/` has not been built yet. Run `npm run pretest` (or `npm run build` with the required environment variables) before invoking `node --test <file>` directly.
- **Placeholder Umami variables**: Production builds validate `PUBLIC_UMAMI_SCRIPT_URL`, `PUBLIC_UMAMI_WEBSITE_ID`, and `PUBLIC_UMAMI_SCRIPT_INTEGRITY` in `src/layouts/BaseLayout.astro`. Use the non-secret placeholder values above (matching `.env.example`) for local and CI dry-run builds. Do not weaken SRI validation rules or commit real secrets.
- **Formatting**: If `npm run format:check` fails, run `npm run format` to format `src`, `test`, `astro.config.mjs`, `package.json`, `tsconfig.json`, and `wrangler.jsonc`.
- **Deployments**: Do not run live Cloudflare Workers deployments from CI or pull requests; Cloudflare Workers Builds handles production deploys from `main`.
