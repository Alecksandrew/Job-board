---
name: dev-team
description: >-
  Runs the Job-board multi-agent development workflow (Product Owner, Architect,
  QA TDD, Backend, Frontend, Code Review, and PR/Jira) on the native Antigravity
  quota. Accepts a Jira issue key (e.g. JB-42) or a free-text spec, creates a
  Gitflow branch from main, opens a PR to main on GitHub, and posts a per-file
  change summary comment on Jira.
---

# dev-team

Activate this skill when the user asks to implement a feature, fix, or Jira issue with the `dev-team` workflow. Execution runs via `run_workflow` using the current Antigravity quota and requires no external LLM API keys.

## Prerequisites and playbooks

- Python 3.10+ on `PATH` (`run_workflow` executes [workflow.py](./workflow.py), which uses `X | None` annotations).
- Docker with Compose v2. The workflow starts Docker Desktop (Windows) if it is not running, then runs `docker compose up -d --wait postgres postgres_test`.
- `git`, `npm`, `docker`, and an authenticated `gh` CLI on `PATH`, plus network access to `origin`. The workflow checks all of these in a preflight before any agent runs.
- A clean tracked working tree (no uncommitted changes to tracked files) when starting a new run. Untracked files that exist before the run are never committed.
- Authenticated `twg` CLI to read, create, and comment on Jira issues (optional for PR creation; if unavailable, the PR Agent logs the gap in `notes` without failing the workflow).
- Agent playbooks in `./agents/` (`workflow.py` loads them all at startup and fails immediately if any is missing or empty). [_shared.md](./agents/_shared.md) (manual-action protocol and `.env` rules) is prepended to every agent:
  - [_shared.md](./agents/_shared.md)
  - [product-owner.md](./agents/product-owner.md)
  - [architect.md](./agents/architect.md)
  - [qa.md](./agents/qa.md)
  - [backend.md](./agents/backend.md)
  - [frontend.md](./agents/frontend.md)
  - [code-review.md](./agents/code-review.md)
  - [pr.md](./agents/pr.md)

## Procedure

### 1. Product Owner (before `workflow.py`)

Follow [product-owner.md](./agents/product-owner.md), [PRODUCT.md](../../../PRODUCT.md), and [AGENTS.md](../../../AGENTS.md). The Product Owner interviews with the `grilling` skill and writes the spec with the template defined in `product-owner.md` (including `Manual prerequisites`).

1. If the input is a Jira key (e.g. `JB-42`) or `/browse/JB-42` URL, read the issue with `twg`.
2. Resolve blocking ambiguities with the user before writing the spec.
3. Present the final spec and map it to `spec` fields (`branch_type`, `touches_backend`, `touches_frontend`, `needs_tests`, `manual_prerequisites`).
4. Wait for explicit user approval before starting the workflow.
5. If no Jira issue exists and `twg` is authenticated, create the issue with the approved spec and keep the key (`JB-XX`).

### 2. Run `workflow.py`

Invoke `run_workflow` with `ScriptPath` set to `.agents/skills/dev-team/workflow.py` and `Args` matching:

```json
{
  "jira_key": "JB-42",
  "spec": {
    "title": "Short summary",
    "problem": "Problem or context",
    "requirements": ["..."],
    "acceptance_criteria": ["..."],
    "out_of_scope": ["..."],
    "manual_prerequisites": [],
    "branch_type": "feature",
    "touches_backend": true,
    "touches_frontend": false,
    "needs_tests": true
  },
  "base_branch": "main",
  "max_retries": 2
}
```

Pass `null` for `jira_key` when no issue exists. `base_branch` defaults to `"main"` and `max_retries` defaults to `2`.

`args` also accepts:

- `budget` (`max_tokens`, `max_agents`, `max_seconds`). Defaults: 10,000,000 tokens (including cache reads), 16 agents, 5400 seconds. Google AI Pro quota is percentage-based (5-hour and weekly windows), so these are conservative starting caps; calibrate them against the quota percentage a first run consumes.
- `resume` (boolean) and `human_notes` (string), used only to continue after a stop (see below).

Execution order in [workflow.py](./workflow.py):

0. Preflight, environment, and Docker: loads every playbook, requires a clean tracked tree (new runs only), checks `git`/`npm`/`docker`/`gh` on `PATH`, `gh auth status`, and `git ls-remote origin`, records pre-existing untracked files, creates `apps/api/.env` and `apps/web/.env` from `.env.example` when missing (aborts if `.env` is not gitignored), checks `docker info`, starts Docker Desktop if needed (waits up to 180s), and brings up the `postgres` and `postgres_test` services.
1. Architect (`model="pro"`): inspects the repo read-only and returns `branch_name`, `summary`, `shared_contracts`, `database_notes`, `backend_tasks`, `frontend_tasks`, and `qa_tasks`.
2. Gitflow: `normalize_gitflow_branch` enforces a lowercase `feature/`, `fix/`, `hotfix/`, `refactor/`, `chore/`, or `release/` prefix; `ensure_gitflow_branch` runs `git fetch origin`, then keeps the branch if it is already checked out (resume), otherwise requires a clean tracked tree and checks out the branch if it exists locally or creates it from `origin/<base_branch>` before any edits.
3. QA — TDD Red (`model="pro"`): runs once, before the retry loop, when `needs_tests` is `true` (default) or `qa_tasks` is non-empty. The QA conversation stays open for every Green turn.
4. Backend (`apps/api`) and/or Frontend (`apps/web`) (`model="inherit"`): each layer runs only if its `touches_*` flag is `true` or its task list is non-empty. Each developer keeps one conversation across retries and receives only the new fixes on later attempts.
5. QA — TDD Green: resumes the QA agent from step 3 and returns `{ passed, summary, failures }`.
6. Code Review (`model="pro"`): receives the authoritative task file list (including new untracked files), runs Prettier only on those files, then checks the diff, security, `npm run lint`, `npm run typecheck`, and acceptance criteria. Returns `{ passed, summary, issues }`.
7. Retry loop: steps 4-6 repeat up to `max_retries + 1` total runs. If QA Green or Code Review fails, the accumulated issues are injected into the next developer turn. QA Red is not repeated.
8. Commit, PR, and Jira:
   - PR Agent (`model="flash"`, no git write access) runs **Phase 0** to plan atomic Conventional Commits (`<type>(<scope>): <summary>`), grouping files by logical scope.
   - The script validates the plan (only task files, never sensitive names such as `.env*` except `.env.example`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`; any omitted file goes into a fallback commit), executes each atomic commit with `Refs: <jira_key>`, and pushes.
   - The same PR Agent writes the PR body and per-file summary in English.
   - The script opens the PR with `gh pr create --base <base_branch>` (reusing an existing PR for the branch) and fails if no PR URL comes back.
   - The same PR Agent posts the Jira comment via `twg` when `jira_key` is set.

## Output

The workflow prints JSON with `pr_url`, `jira_comment_posted`, `overview`, `file_summaries` (`[{ file, reason }]`), and `notes`, and logs `tokens_used()`.

## Constraints and failure handling

- Manual actions: any agent can stop the workflow by returning `needs_human.required = true` (protocol in [_shared.md](./agents/_shared.md)). The script prints `WORKFLOW WAITING FOR YOU` with the agent, the steps the user must perform, and what happens afterwards. When you see it, relay that message to the user and wait for them to confirm. Then call `run_workflow` again with the same `args` plus `"resume": true` and `"human_notes": "<what the user did>"`. Completed steps are skipped (checkpoint in the system temp dir, including the completed-steps list shown in pause messages) and the interrupted agent continues from its partial progress. Agent conversations are not restored on resume: QA Green and developers start a new conversation that receives the previous reports.
- Local `.env` defaults (localhost, `postgres:postgres`) are used as-is. Placeholder values for external services (`your-project.supabase.co`, `your-*-key`) are never invented; the agent requests them through `needs_human`.
- Any other failure (failed preflight, dirty working tree, agent crash, missing or empty playbook, Docker, `git`, or `gh pr create` error, exceeded budget) prints `WORKFLOW PAUSED` with the failed phase, the error, completed steps, and the branch, without opening a PR. Fix the cause and re-run with `"resume": true`.
- Uncommitted changes stay on the branch in both cases.
- Never edit or commit directly on `main`; never stage `.env`, tokens, keys, or out-of-scope files.
- If QA or Code Review still fails after `max_retries`, the PR is opened as `--draft` with remaining blockers recorded.
- If `twg` is not authenticated in the final step, the PR is still opened and the skipped Jira comment is recorded in `notes`.
