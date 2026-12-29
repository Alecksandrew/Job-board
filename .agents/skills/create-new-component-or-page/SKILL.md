---
name: create-new-component-or-page
description: Workflow for creating or updating components, hooks, services, utils, features, or pages in Sync Jobs (`apps/web`). Enforces folder structure, TDD with Jest for business logic, Storybook for UI testing/documentation, `next-intl` (`pt-BR` and `en`), `@base-ui/react` primitives, and Sync Jobs design tokens.
---

# Create New Component or Page

Follow this workflow whenever creating or updating UI, hooks, services, utils, features, or pages in `apps/web`.

## Stack & Rules

- **UI Primitives:** Prefer `@base-ui/react` for interactive/accessible controls; build custom components when Base UI does not cover the need.
- **Styling:** Use semantic tokens from `theme.css`, custom utilities from `utilities.css`, `cva` for variants, and `cn()` from `utils.ts`. Support light and dark modes (`.dark`) with **WCAG AA** contrast.
- **i18n:** Use `next-intl` with `pt-BR` and `en` messages (no hardcoded user-facing strings, placeholders, titles, or `aria-label`s). Use `getTranslations` on the server, `useTranslations` on the client, and `next-intl` formatters for dates/numbers/currencies.
- **Business Logic Tests:** Jest with TDD (RED → GREEN → REFACTOR — see `test-driven-development` skill).
- **UI Tests & Docs:** Storybook (CSF3 `.stories.tsx`).
- **Docs Check:** Follow `AGENTS.md` to verify exact library APIs before coding.

## Folder Structure

```text
src/
├── app/                                   # routes only (thin wrappers)
│   ├── layout.tsx
│   ├── page.tsx
│   ├── [route-name]/
│   │   ├── page.tsx
│   │   ├── loading.tsx
│   │   └── error.tsx
│   └── api/
│       └── [endpoint-name]/
│           └── route.ts
│
├── features/
│   └── [feature-name]/
│       ├── components/
│       │   └── [ComponentName]/
│       │       ├── [ComponentName].tsx
│       │       ├── [ComponentName].types.ts       # optional
│       │       ├── [ComponentName].test.tsx       # optional (logic)
│       │       └── [ComponentName].stories.tsx    # required for UI
│       ├── hooks/
│       │   └── use[HookName]/
│       │       ├── use[HookName].ts
│       │       ├── use[HookName].types.ts         # optional
│       │       └── use[HookName].test.ts          # required
│       ├── services/
│       │   └── [serviceName]Service/
│       │       ├── [serviceName]Service.ts
│       │       ├── [serviceName]Service.types.ts  # optional
│       │       └── [serviceName]Service.test.ts   # required
│       ├── utils/
│       │   └── [utilName]/
│       │       ├── [utilName].ts
│       │       ├── [utilName].types.ts            # optional
│       │       └── [utilName].test.ts             # required
│       ├── schemas.ts
│       ├── types.ts
│       ├── index.ts                       # public API (client)
│       └── server.ts                      # public API (server)
│
├── shared/                                # same pattern for reused code
│   ├── components/
│   ├── hooks/
│   ├── api/
│   ├── services/
│   ├── utils/
│   ├── config/
│   └── types/
│
└── proxy.ts
```

- Keep `app/` thin: routes, metadata, loading/error boundaries, and composing feature exports. (Place localized routes under `[locale]/` when `next-intl` routing is active.)
- Export feature APIs via `index.ts` (client) and `server.ts` (server). Avoid deep imports across features.
- Promote code to `shared/` only when reused across features or acting as design-system primitives.

## Workflow

1. **Plan & Separate:** Check `shared/` and `@base-ui/react` first. Keep business logic (hooks, services, utils, schemas) separate from presentation components.
2. **i18n Keys:** Add all copy to `pt-BR` and `en` message files under a feature/component namespace before or alongside implementation.
3. **TDD with Jest (Business Logic):**
   - **RED:** Write failing Jest tests for behavior and edge cases; run them to confirm failure.
   - **GREEN:** Write minimal code to pass.
   - **REFACTOR:** Clean up while keeping tests green.
4. **Build UI:** Compose `@base-ui/react` primitives (or custom markup when needed) styled with `theme.css` tokens, `utilities.css`, `cva`, and `cn()`. Ensure keyboard navigation, focus rings, labels, and light/dark WCAG AA contrast.
5. **Storybook (UI Components):** Create `[ComponentName].stories.tsx` (CSF3, `tags: ['autodocs']`) covering `Default`, `Loading`, `Empty`, `Error`, variants/disabled, and edge cases. Wrap with `next-intl` decorator and verify light/dark. Add `play` functions for key interactive flows.
6. **Wire Page (if applicable):** Keep `page.tsx` thin — fetch/call `server.ts`, set localized `generateMetadata`, render from `index.ts`, and add `loading.tsx` / `error.tsx` when needed.

## Checklist

- [ ] Structure matches the folder layout; public APIs exported via `index.ts` / `server.ts`.
- [ ] zero hardcoded user-facing strings (`pt-BR` and `en` keys added).
- [ ] `@base-ui/react` + `theme.css` tokens + `cn()` used; WCAG AA in light/dark.
- [ ] Jest tests written TDD-first and passing for business logic.
- [ ] Storybook story covers UI states and documentation.
- [ ] `npm run lint`, `npm run typecheck`, `npm run format` (if needed), and Jest pass.
- [ ] If Jest, Storybook, or `next-intl` is not configured yet, set it up first — never skip or fake verification.
