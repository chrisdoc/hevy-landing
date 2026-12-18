# AGENTS.md

Instructions and local verification commands for contributors and coding agents working in this repository.

## Local Commands

Install dependencies (this also configures the Husky pre-commit hook via the `prepare` script):

```sh
npm install
```

### Formatting

Check formatting across `src`, `test`, `astro.config.mjs`, `package.json`, `tsconfig.json`, and `wrangler.jsonc` without modifying files:

```sh
npm run format:check
```

Format files in place using `.prettierrc.json` (which registers `prettier-plugin-astro` for `*.astro` files):

```sh
npm run format
```

### Type & Astro Checking

Run Astro and TypeScript diagnostics:

```sh
npm run check
```

### Testing

Run the Node test suite:

```sh
npm test
```

### Building

Build the production static site into `dist/`. Production builds require the Umami analytics environment variables (see `.env.example`):

```sh
PUBLIC_UMAMI_SCRIPT_URL=https://analytics.example/script.js \
PUBLIC_UMAMI_WEBSITE_ID=your-hevy-mcp-dev-website-uuid \
npm run build
```

You can also pass `PUBLIC_UMAMI_SCRIPT_INTEGRITY` (as shown in `.env.example`) to include the Umami `<script>` tag with SRI in the built output.

## Pre-Commit Hook

Local commits run `.husky/pre-commit`, which executes:

1. `npx lint-staged` — runs `prettier --check` on staged `.astro`, `.ts`, `.js`, `.mjs`, `.css`, `.json`, and `.jsonc` files without auto-rewriting them.
2. `npm run check` — runs `astro check`.

If formatting or type checks fail, fix the issue (for example with `npm run format`) and re-stage before committing.
