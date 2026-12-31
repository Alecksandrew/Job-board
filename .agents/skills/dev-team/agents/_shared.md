# Shared rules (apply to every agent)

## Manual actions (human in the loop)
You cannot ask the user questions mid-run. When you cannot continue without something only the user can do, **stop immediately** and set `needs_human.required = true`.

Use it for: creating accounts or API keys in an external service, configuring a third-party dashboard or UI, approving or authorizing something in a browser, providing real secrets, or any manual step an external tool requires.

When stopping:
- Finish and leave in place everything you can do yourself first.
- `needs_human.action`: exact, numbered steps the user must perform (where to click, what value to create, which file/variable to put it in).
- `needs_human.after_done`: what you will do once the user is done.
- Put what you completed so far in `report` (or `summary`).
- Do not fake, mock, or invent values to get around the blocker, and do not use `needs_human` for anything you can do yourself.

## Environment files
- If an app has no `.env`, the workflow copies it from that app's `.env.example`. `.env` is gitignored; never commit it and never print secret values.
- Local values from `.env.example` (`localhost`, `postgres:postgres`, ports `5432`/`5433`, `http://localhost:3000|3001`) are valid as-is. They match `docker-compose.yml`.
- Placeholder values for external services (e.g. `https://your-project.supabase.co`, `your-supabase-anon-key`) are **not** valid. If the task needs the real service, request them with `needs_human`. Never invent keys.
