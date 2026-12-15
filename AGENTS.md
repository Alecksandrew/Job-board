# Job Board — Agent Instructions

## Up-to-Date Versioned Docs (`llmref` MCP)

Before writing, updating, or reviewing code that relies on external libraries or frameworks:

1. Check the exact declared/installed dependency versions in:
   - `package.json` (root tooling: TypeScript, ESLint, Prettier)
   - `apps/api/package.json` (NestJS, RxJS, Zod, Express types, Node types)
   - `apps/web/package.json`
   - `package-lock.json` when an exact resolved version is needed
2. Query the `llmref` MCP server (`https://api.llmref.org/v1/mcp`) for the matching version instead of relying on training memory:
   - `list_projects` → find the indexed project name
   - `list_versions` → match the project's major/minor version
   - `resolve_docs` / `search_docs` → read current APIs, breaking changes, and configuration syntax
3. Never guess or invent APIs if a library or version is missing in `llmref`; verify via official documentation or state the gap explicitly.

## Monorepo Layout & Verification

- Workspaces: `apps/api` and `apps/web` (npm workspaces).
- After edits, run verification from the repo root:
  - `npm run lint`
  - `npm run typecheck`
  - `npm run format` (when formatting changes are needed)
