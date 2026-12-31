"""Dynamic Antigravity workflow for the Job Board multi-agent dev team.

Runs on the user's current Antigravity quota via `run_workflow`.
Requires Python 3.10+ (uses `X | None` annotations).

Agent behavior and rules live in `.agents/skills/dev-team/agents/*.md`
(`_shared.md` is prepended to every agent). This script handles orchestration
only: env/Docker bootstrap, Gitflow branch setup, runtime context, JSON output
schemas, retries, budget limits, checkpoints, and pause reporting.

Expected `args`:
  - jira_key: str | None
  - spec: {
      title, problem, requirements, acceptance_criteria, out_of_scope,
      manual_prerequisites, branch_type ("feature" | "fix" | "hotfix" |
      "refactor" | "chore"), touches_backend, touches_frontend, needs_tests
    }
  - base_branch: str (default "main")
  - max_retries: int (default 2)
  - budget: { max_tokens, max_agents, max_seconds } (optional, see DEFAULT_BUDGET)
  - resume: bool (default false) - reuse the checkpoint and skip completed steps
  - human_notes: str (optional) - what the user did manually; shown to every agent

Stops without opening a PR in two cases:
  - WORKFLOW WAITING FOR YOU: an agent needs a manual action from the user.
  - WORKFLOW PAUSED: unexpected failure (agent crash, Docker/Git error, budget).
Both save a checkpoint (temp dir). Re-run with the same args plus `resume: true`
(and `human_notes` after a manual action) to continue; the branch and its
uncommitted changes are kept.
"""

import asyncio
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

WORKSPACE_ROOT = Path(WORKSPACES[0]) if WORKSPACES else Path.cwd()
AGENTS_DIR = WORKSPACE_ROOT / ".agents" / "skills" / "dev-team" / "agents"
GITFLOW_PREFIXES = ("feature/", "fix/", "hotfix/", "refactor/", "chore/", "release/")
DOCKER_SERVICES = ("postgres", "postgres_test")
DOCKER_DESKTOP_EXE = r"C:\Program Files\Docker\Docker\Docker Desktop.exe"
DOCKER_START_TIMEOUT_SECONDS = 180
ENV_APPS = ("apps/api", "apps/web")

# total_tokens includes cache reads, which dominate multi-turn agents.
# Google AI Pro quota is percentage-based (5-hour + weekly windows), so these are
# conservative starting caps. Calibrate after a first run using the logged token
# count versus the quota percentage consumed.
DEFAULT_BUDGET = {"max_tokens": 3_000_000, "max_agents": 16, "max_seconds": 3600}

HUMAN_SCHEMA = {
    "type": "object",
    "properties": {
        "required": {"type": "boolean"},
        "action": {"type": "string"},
        "after_done": {"type": "string"},
    },
    "required": ["required"],
}

state = {"phase": "init", "branch": None, "completed": []}


class HumanActionRequired(Exception):
    def __init__(self, who: str, action: str, after_done: str):
        super().__init__(action)
        self.who = who
        self.action = action
        self.after_done = after_done


def enter_phase(name: str) -> None:
    state["phase"] = name
    phase(name)


def mark_done(step: str) -> None:
    state["completed"].append(step)


def with_human(schema: dict) -> dict:
    """Return a copy of an object schema with the optional `needs_human` field."""
    out = json.loads(json.dumps(schema))
    out["properties"]["needs_human"] = HUMAN_SCHEMA
    return out


REPORT_SCHEMA = with_human(
    {"type": "object", "properties": {"report": {"type": "string"}}, "required": ["report"]}
)


def read_md(filename: str) -> str:
    path = AGENTS_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"Missing agent playbook: {path}")
    content = path.read_text(encoding="utf-8").strip()
    if not content:
        raise ValueError(f"Agent playbook is empty: {path}")
    return content


def playbook(filename: str) -> str:
    """Shared rules + the agent-specific playbook."""
    return f"{read_md('_shared.md')}\n\n---\n\n{read_md(filename)}"


def run_cmd(*cmd: str, timeout: int = 300) -> subprocess.CompletedProcess:
    return subprocess.run(
        list(cmd),
        cwd=str(WORKSPACE_ROOT),
        capture_output=True,
        text=True,
        check=False,
        timeout=timeout,
    )


# ---------------------------------------------------------------- environment


def ensure_env_files() -> None:
    """Create each app's `.env` from `.env.example` when missing (local defaults)."""
    for app in ENV_APPS:
        example = WORKSPACE_ROOT / app / ".env.example"
        target = WORKSPACE_ROOT / app / ".env"
        if target.exists() or not example.exists():
            continue
        ignored = run_cmd("git", "check-ignore", "-q", f"{app}/.env")
        if ignored.returncode != 0:
            raise RuntimeError(f"{app}/.env is not gitignored; refusing to create it.")
        target.write_text(example.read_text(encoding="utf-8"), encoding="utf-8")
        log(f"Created {app}/.env from .env.example (local defaults)")


def docker_running() -> bool:
    try:
        return run_cmd("docker", "info", timeout=30).returncode == 0
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return False


async def ensure_docker_and_db() -> None:
    """Start Docker Desktop if needed, then bring up the project's Postgres containers."""
    if not docker_running():
        if os.name != "nt" or not Path(DOCKER_DESKTOP_EXE).exists():
            raise RuntimeError("Docker is not running and could not be started automatically.")
        log("Docker is not running. Starting Docker Desktop...")
        subprocess.Popen([DOCKER_DESKTOP_EXE], cwd=str(WORKSPACE_ROOT))
        waited = 0
        while not docker_running():
            if waited >= DOCKER_START_TIMEOUT_SECONDS:
                raise RuntimeError(
                    f"Docker did not become ready within {DOCKER_START_TIMEOUT_SECONDS}s."
                )
            await asyncio.sleep(5)
            waited += 5

    res = run_cmd("docker", "compose", "up", "-d", "--wait", *DOCKER_SERVICES, timeout=300)
    if res.returncode != 0:
        raise RuntimeError(f"`docker compose up` failed: {res.stderr.strip()[:500]}")
    log("Docker running; containers up:", ", ".join(DOCKER_SERVICES))


# ------------------------------------------------------------------------ git


def normalize_gitflow_branch(branch_name: str, default_type: str, jira_key: str | None) -> str:
    """Ensure branch name strictly follows Gitflow (<type>/<slug>)."""
    cleaned = branch_name.strip().replace(" ", "-")
    cleaned = re.sub(r"[^a-zA-Z0-9/_-]", "", cleaned)
    if not cleaned.startswith(GITFLOW_PREFIXES):
        prefix = default_type if f"{default_type}/" in GITFLOW_PREFIXES else "feature"
        slug = cleaned.lstrip("/")
        if jira_key and jira_key.lower() not in slug.lower():
            slug = f"{jira_key.lower()}-{slug}"
        cleaned = f"{prefix}/{slug}"
    return cleaned.lower()


def ensure_gitflow_branch(branch_name: str, base_branch: str) -> None:
    """Fetch origin, then create the branch from origin/<base_branch> (or reuse it if it exists)."""
    fetch = run_cmd("git", "fetch", "origin")
    if fetch.returncode != 0:
        raise RuntimeError(f"`git fetch origin` failed: {fetch.stderr.strip()[:500]}")

    exists = run_cmd("git", "rev-parse", "--verify", f"refs/heads/{branch_name}")
    if exists.returncode == 0:
        res = run_cmd("git", "checkout", branch_name)
    else:
        res = run_cmd("git", "checkout", "-b", branch_name, "--no-track", f"origin/{base_branch}")
    if res.returncode != 0:
        raise RuntimeError(
            f"Failed to prepare Gitflow branch '{branch_name}' from 'origin/{base_branch}': "
            f"{res.stderr.strip()[:500]}"
        )


# ---------------------------------------------------------------- checkpoints

spec = args["spec"]
jira_key = args.get("jira_key")
base_branch = args.get("base_branch", "main")
max_retries = int(args.get("max_retries", 2))
budget = {**DEFAULT_BUDGET, **args.get("budget", {})}
default_branch_type = spec.get("branch_type", "feature")
human_notes = (args.get("human_notes") or "").strip()

spec_block = json.dumps(spec, ensure_ascii=False, indent=2)
jira_label = jira_key or "no-jira"

_ck_key = re.sub(r"[^a-z0-9]+", "-", (jira_key or spec["title"]).lower()).strip("-")[:60]
CHECKPOINT = Path(tempfile.gettempdir()) / "dev-team" / f"{WORKSPACE_ROOT.name}-{_ck_key}.json"
ck = {"results": {}, "partial": {}}
if args.get("resume") and CHECKPOINT.exists():
    ck = json.loads(CHECKPOINT.read_text(encoding="utf-8"))
    log("Resuming from checkpoint:", ", ".join(ck["results"]) or "no completed steps")


def save_ck() -> None:
    CHECKPOINT.parent.mkdir(parents=True, exist_ok=True)
    CHECKPOINT.write_text(json.dumps(ck, ensure_ascii=False, indent=2), encoding="utf-8")


def gate(key: str, who: str, result):
    """Stop the workflow if the agent asked for a manual action; otherwise cache the result."""
    needs = (result.get("needs_human") or {}) if isinstance(result, dict) else {}
    if needs.get("required"):
        ck["partial"][key] = result.get("report") or result.get("summary") or ""
        save_ck()
        raise HumanActionRequired(who, needs.get("action", ""), needs.get("after_done", ""))
    ck["results"][key] = result
    ck["partial"].pop(key, None)
    save_ck()
    return result


async def run_step(key: str, who: str, call):
    """Run `call()` (returns an awaitable) unless the step is already checkpointed."""
    if key in ck["results"]:
        log("Skipping completed step:", key)
        return ck["results"][key]
    return gate(key, who, await call())


def resume_context(key: str) -> str:
    parts = []
    if human_notes:
        parts.append(f"- User notes (manual actions the user already completed): {human_notes}")
    if key in ck["partial"]:
        parts.append(
            "- Your previous run stopped to wait for the user. Progress so far:\n"
            f"{ck['partial'][key]}\n  Continue from there; do not redo finished work."
        )
    return ("\n" + "\n".join(parts)) if parts else ""


def print_waiting(exc: HumanActionRequired) -> None:
    print(
        "WORKFLOW WAITING FOR YOU - no PR was opened.\n"
        f"- Agent: {exc.who} (phase: {state['phase']})\n"
        f"- What you need to do:\n{exc.action}\n"
        f"- After that: {exc.after_done or 'the agent continues from where it stopped'}\n"
        f"- Branch: {state['branch'] or 'not created yet'} (uncommitted changes were kept)\n"
        '- To continue: re-run dev-team with the same args plus "resume": true and '
        '"human_notes": "<what you did>".'
    )


def print_paused(error: BaseException) -> None:
    detail = str(error).strip().replace("\n", " ")[:500] or "no message"
    done = ", ".join(state["completed"]) or "nothing"
    print(
        "WORKFLOW PAUSED - no PR was opened.\n"
        f"- Failed phase: {state['phase']}\n"
        f"- Error: {type(error).__name__}: {detail}\n"
        f"- Completed before failure: {done}\n"
        f"- Branch: {state['branch'] or 'not created yet'} "
        "(uncommitted changes were kept)\n"
        '- Next step: fix the cause and re-run with the same args plus "resume": true '
        "to skip completed steps."
    )


# ------------------------------------------------------------------- pipeline


async def pipeline(scope):
    # 0. Environment and infrastructure
    enter_phase("Environment, Docker & Database")
    ensure_env_files()
    await ensure_docker_and_db()
    mark_done("env files + docker + postgres containers")

    # 1. Architect
    enter_phase("Architect")
    plan = await run_step(
        "architect",
        "Architect Agent",
        lambda: agent(
            f"""{playbook("architect.md")}

## Execution Context
- Jira: {jira_label}
- Base branch: `{base_branch}`
- Suggested prefix: `{default_branch_type}/`
- Spec:
{spec_block}{resume_context("architect")}""",
            schema=with_human(
                {
                    "type": "object",
                    "properties": {
                        "branch_name": {"type": "string"},
                        "summary": {"type": "string"},
                        "shared_contracts": {"type": "array", "items": {"type": "string"}},
                        "database_notes": {"type": "array", "items": {"type": "string"}},
                        "backend_tasks": {"type": "array", "items": {"type": "string"}},
                        "frontend_tasks": {"type": "array", "items": {"type": "string"}},
                        "qa_tasks": {"type": "array", "items": {"type": "string"}},
                    },
                    "required": [
                        "branch_name",
                        "summary",
                        "shared_contracts",
                        "backend_tasks",
                        "frontend_tasks",
                        "qa_tasks",
                    ],
                }
            ),
            role="Architect Agent",
            model="pro",
        ),
    )

    branch_name = normalize_gitflow_branch(plan["branch_name"], default_branch_type, jira_key)
    plan["branch_name"] = branch_name
    ensure_gitflow_branch(branch_name, base_branch)
    state["branch"] = branch_name
    mark_done(f"architect plan + branch {branch_name}")
    log("Gitflow branch ready:", branch_name, f"(from origin/{base_branch}) -", plan["summary"])

    plan_block = json.dumps({k: v for k, v in plan.items() if k != "needs_human"},
                            ensure_ascii=False, indent=2)
    run_backend = bool(spec.get("touches_backend")) or bool(plan["backend_tasks"])
    run_frontend = bool(spec.get("touches_frontend")) or bool(plan["frontend_tasks"])
    run_qa = bool(spec.get("needs_tests", True)) or bool(plan["qa_tasks"])

    # 2. QA - TDD Red (runs once, before the retry loop)
    qa_agent = None
    qa_red_report = "Skipped (no QA scope)."
    if run_qa:
        qa_agent = agent(playbook("qa.md"), role="QA Agent", model="pro")
        enter_phase("QA - TDD Red")
        red = await run_step(
            "qa_red",
            "QA Agent",
            lambda: qa_agent(
                f"""## Execution Context - Phase 1: TDD RED
- Branch: `{branch_name}`
- Affected layers: backend={run_backend}, frontend={run_frontend}
- Spec:
{spec_block}
- Architecture Plan:
{plan_block}{resume_context("qa_red")}""",
                schema=REPORT_SCHEMA,
            ),
        )
        qa_red_report = red["report"]
        mark_done("qa red")
        log("QA (Red):", qa_red_report[:240])

    feedback = ""
    review_report = None
    qa_green_report = None

    for attempt in range(max_retries + 1):
        n = attempt + 1
        fb_section = f"\n- Priority fixes from previous review:\n{feedback}" if feedback else ""

        # 3. Backend & Frontend Developers
        enter_phase(f"Develop (attempt {n})")
        backend_report = "Skipped (no backend scope)."
        if run_backend:
            res = await run_step(
                f"backend:{attempt}",
                f"Backend Developer #{n}",
                lambda: agent(
                    f"""{playbook("backend.md")}

## Execution Context
- Branch: `{branch_name}`
- Spec:
{spec_block}
- Architecture Plan:
{plan_block}
- QA Red Report:
{qa_red_report}{fb_section}{resume_context(f"backend:{attempt}")}""",
                    schema=REPORT_SCHEMA,
                    role=f"Backend Developer #{n}",
                    model="inherit",
                ),
            )
            backend_report = res["report"]
            mark_done(f"backend (attempt {n})")
            log("Backend:", backend_report[:240])

        frontend_report = "Skipped (no frontend scope)."
        if run_frontend:
            res = await run_step(
                f"frontend:{attempt}",
                f"Frontend Developer #{n}",
                lambda: agent(
                    f"""{playbook("frontend.md")}

## Execution Context
- Branch: `{branch_name}`
- Spec:
{spec_block}
- Architecture Plan:
{plan_block}
- QA Red Report:
{qa_red_report}
- Backend Report:
{backend_report}{fb_section}{resume_context(f"frontend:{attempt}")}""",
                    schema=REPORT_SCHEMA,
                    role=f"Frontend Developer #{n}",
                    model="inherit",
                ),
            )
            frontend_report = res["report"]
            mark_done(f"frontend (attempt {n})")
            log("Frontend:", frontend_report[:240])

        # 4. QA - TDD Green (same QA conversation as the Red phase)
        qa_green_report = None
        if run_qa and qa_agent is not None:
            enter_phase(f"QA - TDD Green (attempt {n})")
            qa_green_report = await run_step(
                f"qa_green:{attempt}",
                "QA Agent",
                lambda: qa_agent(
                    f"""## Execution Context - Phase 2: TDD GREEN
- Branch: `{branch_name}`
- QA Red Report:
{qa_red_report}
- Backend Report:
{backend_report}
- Frontend Report:
{frontend_report}{fb_section}{resume_context(f"qa_green:{attempt}")}""",
                    schema=with_human(
                        {
                            "type": "object",
                            "properties": {
                                "passed": {"type": "boolean"},
                                "summary": {"type": "string"},
                                "failures": {"type": "array", "items": {"type": "string"}},
                            },
                            "required": ["passed", "summary", "failures"],
                        }
                    ),
                ),
            )
            mark_done(f"qa green (attempt {n})")
            log("QA (Green) passed:", qa_green_report["passed"], "-", qa_green_report["summary"])

        # 5. Code Review
        enter_phase(f"Code Review (attempt {n})")
        review_report = await run_step(
            f"review:{attempt}",
            f"Code Review Agent #{n}",
            lambda: agent(
                f"""{playbook("code-review.md")}

## Execution Context
- Branch: `{branch_name}`
- Base branch: `{base_branch}`
- QA Green Report: {json.dumps(qa_green_report, ensure_ascii=False)}{resume_context(f"review:{attempt}")}""",
                schema=with_human(
                    {
                        "type": "object",
                        "properties": {
                            "passed": {"type": "boolean"},
                            "summary": {"type": "string"},
                            "issues": {"type": "array", "items": {"type": "string"}},
                        },
                        "required": ["passed", "summary", "issues"],
                    }
                ),
                role=f"Code Review Agent #{n}",
                model="pro",
            ),
        )
        mark_done(f"code review (attempt {n})")
        log("Code Review passed:", review_report["passed"], "-", review_report["summary"])

        qa_ok = True if not run_qa else bool(qa_green_report and qa_green_report["passed"])
        if qa_ok and review_report["passed"]:
            break

        combined_issues = []
        if run_qa and qa_green_report and not qa_green_report["passed"]:
            combined_issues.append(
                "QA test failures:\n- "
                + "\n- ".join(qa_green_report["failures"] or [qa_green_report["summary"]])
            )
        if not review_report["passed"]:
            combined_issues.append(
                "Code Review issues:\n- "
                + "\n- ".join(review_report["issues"] or [review_report["summary"]])
            )
        feedback = "\n\n".join(combined_issues)

    if qa_agent is not None:
        del qa_agent

    # 6. PR & Jira Summary
    enter_phase("PR & Jira Summary")
    all_passed = bool(review_report and review_report["passed"]) and (
        True if not run_qa else bool(qa_green_report and qa_green_report["passed"])
    )
    pr_title = f"{f'[{jira_key}] ' if jira_key else ''}{default_branch_type}: {spec['title']}"

    pr_result = await run_step(
        "pr",
        "PR Agent",
        lambda: agent(
            f"""{playbook("pr.md")}

## Execution Context
- Branch: `{branch_name}`
- Base branch: `{base_branch}`
- Draft PR (`all_passed={all_passed}`): {not all_passed}
- PR Title: `{pr_title}`
- Jira key: `{jira_label}`
- Spec:
{spec_block}
- QA Green Report: {json.dumps(qa_green_report, ensure_ascii=False)}
- Code Review Report: {json.dumps(review_report, ensure_ascii=False)}{resume_context("pr")}""",
            schema=with_human(
                {
                    "type": "object",
                    "properties": {
                        "pr_url": {"type": "string"},
                        "jira_comment_posted": {"type": "boolean"},
                        "overview": {"type": "string"},
                        "file_summaries": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "file": {"type": "string"},
                                    "reason": {"type": "string"},
                                },
                                "required": ["file", "reason"],
                            },
                        },
                        "notes": {"type": "string"},
                    },
                    "required": ["pr_url", "jira_comment_posted", "overview", "file_summaries"],
                }
            ),
            role="PR Agent",
            model="flash",
        ),
    )
    mark_done("pr")
    log("Tokens used (pipeline):", tokens_used(scope))
    return pr_result


try:
    result = await with_budget(
        pipeline,
        max_tokens=budget["max_tokens"],
        max_agents=budget["max_agents"],
        max_seconds=budget["max_seconds"],
    )
    result.pop("needs_human", None)
    CHECKPOINT.unlink(missing_ok=True)
    print(json.dumps(result, ensure_ascii=False, indent=2))
except HumanActionRequired as exc:
    print_waiting(exc)
except BudgetExceeded as exc:
    print_paused(exc)
except Exception as exc:
    print_paused(exc)
