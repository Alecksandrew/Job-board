---
name: clean-code
description: >-
  Pragmatic Clean Code guidelines for TypeScript, NestJS, Prisma, and Next.js/React
  in the Job-board monorepo. Use when writing, refactoring, or reviewing backend
  or frontend code to ensure readability, clear boundaries, and maintainability.
---

# Clean Code Guidelines (TypeScript / NestJS / Next.js)

Apply pragmatically — optimize for clarity and changeability, not dogma.

## Naming & Readability
- Use intention-revealing names; booleans start with `is`, `has`, `can`, or `should`.
- Avoid generic suffixes (`Manager`, `Helper`, `Data`, `Info`) when a domain noun fits.
- Prefer `unknown` over `any`; narrow with type guards or Zod schemas.

## Functions & Control Flow
- Keep one clear responsibility and one level of abstraction per function. Extract a private helper when a function mixes orchestration with low-level parsing, formatting, or validation (typically > ~40 lines).
- Do **not** split trivial logic or React JSX into tiny artificial fragments just to hit a line count.
- Prefer guard clauses / early returns over deep `if/else` nesting (max 2–3 levels).
- Prefer an options object over 4+ positional arguments (NestJS DI constructors excluded).
- Handle errors explicitly with domain/typed errors; never swallow exceptions silently and never leak secrets/PII in error messages or logs.

## Comments & Dead Code
- Do not write comments that restate *what* the code does; comment only *why* (non-obvious invariants, workarounds, regex intent, external constraints).
- Remove unused imports, variables, debug logs, and commented-out code.

## Layer Boundaries
- **Backend (`apps/api`)**: Controllers handle HTTP, validation, and mapping only; Services own business rules; Prisma/DB calls stay encapsulated and transactional when multi-step writes must be atomic.
- **Frontend (`apps/web`)**: Keep components focused on rendering and interaction; extract non-trivial state, data fetching, or business logic into hooks, utils, or services. Never hardcode user-facing copy (use `next-intl`).
