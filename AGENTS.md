# Agent Instructions

## Local Validation Commands

- `npm test` — Runs `pretest` (`scripts/pretest-build.mjs`) to build `dist/` once with fallback test values for `PUBLIC_UMAMI_SCRIPT_URL` and `PUBLIC_UMAMI_WEBSITE_ID` (preserving any values already set in the environment), then executes the Node test suite (`node --test`) in parallel against the built output.
- `npm run check` — Runs Astro and TypeScript typechecking (`astro check`).
- `npm run build` — Runs the production Astro build (`astro build`). Direct calls require `PUBLIC_UMAMI_SCRIPT_URL` and `PUBLIC_UMAMI_WEBSITE_ID` to be set in the environment (see `.env.example`).

## Running Single Test Files

Running a test file directly with `node --test <file>` bypasses npm's `pretest` hook. Tests that inspect built output under `dist/` assert that those artifacts exist and will fail if `dist/` has not been built yet. Run `npm run pretest` (or `npm run build` with the required environment variables) before invoking `node --test <file>` directly.
