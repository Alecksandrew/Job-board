"""Dynamic Antigravity workflow for the Job Board multi-agent dev team.

Runs on the user's current Antigravity quota via `run_workflow`.
Requires Python 3.10+ (uses `X | None` annotations).

Agent behavior and rules live in `.agents/skills/dev-team/agents/*.md`
(`_shared.md` is prepended to every agent). This script handles orchestration
only: preflight checks, env/Docker bootstrap, Gitflow branch setup, runtime
context, JSON output schemas, retries, budget limits, checkpoints, deterministic
commit/push/PR creation, and pause reporting.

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
  - WORKFLOW PAUSED: unexpected failure (preflight, agent crash, Docker/Git/gh
    error, budget).
Both save a checkpoint (temp dir). Re-run with the same args plus `resume: true`
(and `human_notes` after a manual action) to continue; the branch and its
uncommitted changes are kept.
"""

import asyncio
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

WORKSPACE_ROOT = Path(WORKSPACES[0]) if WORKSPACES else Path.cwd()
AGENTS_DIR = WORKSPACE_ROOT / ".agents" / "skills" / "dev-team" / "agents"
PLAYBOOK_FILES = (
    "_shared.md",
    "architect.md",
    "qa.md",
    "backend.md",
    "frontend.md",
    "code-review.md",
    "pr.md",
)
GITFLOW_PREFIXES = ("feature/", "fix/", "hotfix/", "refactor/", "chore/", "release/")
COMMIT_TYPES = {"feature": "feat", "fix": "fix", "hotfix": "fix", "refactor": "refactor",
                "chore": "chore", "release": "chore"}
DOCKER_SERVICES = ("postgres", "postgres_test")
DOCKER_DESKTOP_EXE = r"C:\Program Files\Docker\Docker\Docker Desktop.exe"
DOCKER_START_TIMEOUT_SECONDS = 180
ENV_APPS = ("apps/api", "apps/web")
# Never committed even if not gitignored (.env.example is allowed).
SENSITIVE_FILE = re.compile(r"(^|/)(\.env(\..+)?|[^/]*\.(pem|key|p12|pfx)|id_rsa[^/]*)$", re.I)
PR_URL = re.compile(r"https://github\.com/[^\s]+/pull/\d+")

# total_tokens includes cache reads, which dominate multi-turn agents.
# Google AI Pro quota is percentage-based (5-hour + weekly windows), so these are
# conservative starting caps. Calibrate after a first run using the logged token
# count versus the quota percentage consumed.
DEFAULT_BUDGET = {"max_tokens": 10_000_000, "max_agents": 16, "max_seconds": 5400}

HUMAN_SCHEMA = {
    "type": "object",
    "properties": {
        "required": {"type": "boolean"},
        "action": {"type": "string"},
        "after_done": {"type": "string"},
    },
    "required": ["required"],
}

PLAYBOOKS: dict[str, str] = {}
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


def load_playbooks() -> None:
    """Read every playbook up front so a missing file fails before any agent runs
    and later branch checkouts cannot remove them mid-run."""
    for filename in PLAYBOOK_FILES:
        PLAYBOOKS[filename] = read_md(filename)


def playbook(filename: str) -> str:
    """Shared rules + the agent-specific playbook."""
    return f"{PLAYBOOKS['_shared.md']}\n\n---\n\n{PLAYBOOKS[filename]}"


def run_cmd(*cmd: str, timeout: int = 300) -> subprocess.CompletedProcess:
    return subprocess.run(
        list(cmd),
        cwd=str(WORKSPACE_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        timeout=timeout,
    )


def git_out(*git_args: str, timeout: int = 300) -> str:
    res = run_cmd("git", *git_args, timeout=timeout)
    if res.returncode != 0:
        raise RuntimeError(f"`git {' '.join(git_args)}` failed: {res.stderr.strip()[:500]}")
    return res.stdout


def lines(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if line.strip()]


# ------------------------------------------------------------------ preflight


def preflight(jira_key: str | None) -> None:
    """Fail fast on missing tools/auth before spending any quota."""
    missing = [tool for tool in ("git", "npm", "docker", "gh") if not shutil.which(tool)]
    if missing:
        raise RuntimeError(f"Required CLI not found on PATH: {', '.join(missing)}")

    auth = run_cmd("gh", "auth", "status", timeout=60)
    if auth.returncode != 0:
        raise RuntimeError(
            "`gh auth status` failed; run `gh auth login`. "
            f"{(auth.stderr or auth.stdout).strip()[:300]}"
        )

    remote = run_cmd("git", "ls-remote", "--exit-code", "origin", "HEAD", timeout=60)
    if remote.returncode != 0:
        raise RuntimeError(f"Cannot reach `origin`: {remote.stderr.strip()[:300]}")

    if jira_key and not shutil.which("twg"):
        log("Warning: `twg` not found; the Jira comment will be skipped.")
    log("Preflight OK: playbooks, git, npm, docker, gh (authenticated), origin reachable")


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


def current_branch() -> str:
    return git_out("rev-parse", "--abbrev-ref", "HEAD").strip()


def require_clean_tree(context: str) -> None:
    """Abort if tracked files have uncommitted changes (they would leak into the task)."""
    dirty = lines(git_out("status", "--porcelain", "--untracked-files=no"))
    if dirty:
        listed = ", ".join(entry[3:] if len(entry) > 3 else entry for entry in dirty[:10])
        raise RuntimeError(
            f"Uncommitted tracked changes found ({context}). Commit or stash them first: {listed}"
        )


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
    """Fetch origin, then create the branch from origin/<base_branch> (or reuse it).

    If the branch is already checked out (resume), it is kept as-is together with
    its uncommitted task changes. Switching branches requires a clean tracked tree.
    """
    git_out("fetch", "origin")
    if current_branch() == branch_name:
        return
    require_clean_tree(f"before switching to '{branch_name}'")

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


def untracked_files() -> list[str]:
    return lines(git_out("ls-files", "--others", "--exclude-standard"))


def working_task_files() -> list[str]:
    """Uncommitted task changes: tracked diffs vs HEAD + untracked files created
    during the run (files untracked before the run started are excluded)."""
    baseline = set(ck["meta"].get("baseline_untracked", []))
    changed = lines(git_out("diff", "--name-only", "HEAD"))
    new = [f for f in untracked_files() if f not in baseline]
    return sorted(set(changed) | set(new))


def all_task_files(base_branch: str) -> list[str]:
    """Everything the task touched: commits on the branch + uncommitted task changes."""
    committed = lines(git_out("diff", "--name-only", f"origin/{base_branch}...HEAD"))
    return sorted(set(committed) | set(working_task_files()))


def is_sensitive(path: str) -> bool:
    return bool(SENSITIVE_FILE.search(path)) and not path.endswith(".env.example")


CONVENTIONAL_COMMIT_RE = re.compile(
    r"^(feat|fix|refactor|test|chore|docs|style|perf|build|ci)(\([^)]+\))?!?: .+"
)


def normalize_commit_plan(
    raw_plan: list[dict] | None,
    allowed_files: list[str],
    fallback_subject: str,
    jira_key: str | None,
) -> list[tuple[list[str], list[str]]]:
    """Validate and normalize an agent-produced atomic commit plan.

    Only files in `allowed_files` are accepted, each file is assigned at most
    once, and any omitted task file is placed in a final fallback commit so
    nothing is left uncommitted.
    """
    allowed = set(allowed_files)
    assigned: set[str] = set()
    plan: list[tuple[list[str], list[str]]] = []

    def build_message(subject: str) -> list[str]:
        cleaned = subject.strip().splitlines()[0].strip() if subject.strip() else ""
        if not CONVENTIONAL_COMMIT_RE.match(cleaned):
            cleaned = fallback_subject
        parts = [cleaned]
        if jira_key:
            parts.append(f"Refs: {jira_key}")
        return parts

    for group in raw_plan or []:
        if not isinstance(group, dict):
            continue
        raw_files = group.get("files")
        if not isinstance(raw_files, list):
            continue
        group_files: list[str] = []
        for path in raw_files:
            if not isinstance(path, str):
                continue
            normalized = path.replace("\\", "/").strip()
            if normalized in allowed and normalized not in assigned:
                assigned.add(normalized)
                group_files.append(normalized)
        if not group_files:
            continue
        raw_message = group.get("message")
        subject = raw_message if isinstance(raw_message, str) else ""
        plan.append((group_files, build_message(subject)))

    remaining = [f for f in allowed_files if f not in assigned]
    if remaining:
        plan.append((remaining, build_message(fallback_subject)))

    return plan


def commit_and_push(
    branch_name: str,
    base_branch: str,
    fallback_subject: str,
    jira_key: str | None,
    commit_plan: list[dict] | None = None,
) -> dict:
    """Stage only task files (never sensitive ones) in atomic commits, then push. Idempotent."""
    files = working_task_files()
    blocked = [f for f in files if is_sensitive(f)]
    to_stage = [f for f in files if f not in blocked]
    plan = normalize_commit_plan(commit_plan, to_stage, fallback_subject, jira_key)

    committed_files: list[str] = []
    commit_messages: list[str] = []
    for group_files, message in plan:
        for i in range(0, len(group_files), 100):
            git_out("add", "-A", "--", *group_files[i : i + 100])

        staged = lines(git_out("diff", "--cached", "--name-only"))
        if not staged:
            continue
        commit_args = ["commit"]
        for part in message:
            commit_args += ["-m", part]
        git_out(*commit_args)
        committed_files.extend(staged)
        commit_messages.append(message[0])
        log(f"Committed {len(staged)} file(s): {message[0]}")

    ahead = int(git_out("rev-list", "--count", f"origin/{base_branch}..HEAD").strip() or 0)
    if ahead == 0:
        raise RuntimeError("No changes to commit or push; nothing to open a PR for.")
    git_out("push", "-u", "origin", branch_name, timeout=300)
    log(f"Pushed {branch_name} ({ahead} commit(s) ahead of origin/{base_branch})")
    return {"staged": committed_files, "blocked": blocked, "commits": commit_messages}


def open_or_get_pr(branch_name: str, base_branch: str, title: str, body: str, draft: bool) -> str:
    """Return the PR URL for the branch, creating the PR if it does not exist yet."""
    view = run_cmd("gh", "pr", "view", branch_name, "--json", "url", "-q", ".url", timeout=60)
    existing = PR_URL.search(view.stdout or "") if view.returncode == 0 else None
    if existing:
        log("PR already exists:", existing.group(0))
        return existing.group(0)

    body_file = CHECKPOINT.parent / f"{CHECKPOINT.stem}-pr-body.md"
    body_file.parent.mkdir(parents=True, exist_ok=True)
    body_file.write_text(body, encoding="utf-8")
    cmd = ["gh", "pr", "create", "--base", base_branch, "--head", branch_name,
           "--title", title, "--body-file", str(body_file)]
    if draft:
        cmd.append("--draft")
    res = run_cmd(*cmd, timeout=120)
    found = PR_URL.search(f"{res.stdout}\n{res.stderr}")
    if res.returncode != 0 or not found:
        raise RuntimeError(
            f"`gh pr create` failed (exit {res.returncode}): "
            f"{(res.stderr or res.stdout).strip()[:500]}"
        )
    body_file.unlink(missing_ok=True)
    return found.group(0)


# ---------------------------------------------------------------- checkpoints

spec = args["spec"]
jira_key = args.get("jira_key")
base_branch = args.get("base_branch", "main")
max_retries = int(args.get("max_retries", 2))
budget = {**DEFAULT_BUDGET, **args.get("budget", {})}
default_branch_type = spec.get("branch_type", "feature")
human_notes = (args.get("human_notes") or "").strip()
resuming = bool(args.get("resume"))

spec_block = json.dumps(spec, ensure_ascii=False, indent=2)
jira_label = jira_key or "no-jira"

_ck_key = re.sub(r"[^a-z0-9]+", "-", (jira_key or spec["title"]).lower()).strip("-")[:60]
CHECKPOINT = Path(tempfile.gettempdir()) / "dev-team" / f"{WORKSPACE_ROOT.name}-{_ck_key}.json"
ck: dict = {}
if resuming and CHECKPOINT.exists():
    ck = json.loads(CHECKPOINT.read_text(encoding="utf-8"))
for _k, _default in (("results", {}), ("partial", {}), ("meta", {}), ("completed", [])):
    ck.setdefault(_k, _default)
# Share the list so completed steps survive pauses and show up after a resume.
state["completed"] = ck["completed"]
state["branch"] = ck["meta"].get("branch")
if resuming:
    log("Resuming from checkpoint:", ", ".join(ck["completed"]) or "no completed steps")


def save_ck() -> None:
    CHECKPOINT.parent.mkdir(parents=True, exist_ok=True)
    CHECKPOINT.write_text(json.dumps(ck, ensure_ascii=False, indent=2), encoding="utf-8")


def mark_done(step: str) -> None:
    if step not in state["completed"]:
        state["completed"].append(step)
    save_ck()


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
    # 0. Preflight, environment and infrastructure
    enter_phase("Preflight, Docker & Database")
    load_playbooks()
    if not resuming:
        require_clean_tree("before starting a new run")
    preflight(jira_key)
    if "baseline_untracked" not in ck["meta"]:
        ck["meta"]["baseline_untracked"] = untracked_files()
        save_ck()
    ensure_env_files()
    await ensure_docker_and_db()
    mark_done("preflight + env files + docker + postgres containers")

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
    ck["meta"]["branch"] = branch_name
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

    # Developers keep one conversation across retries (like QA), so each retry
    # builds on what they already read and changed instead of starting over.
    backend_agent = (
        agent(playbook("backend.md"), role="Backend Developer", model="inherit")
        if run_backend else None
    )
    frontend_agent = (
        agent(playbook("frontend.md"), role="Frontend Developer", model="inherit")
        if run_frontend else None
    )
    briefed = {"backend": False, "frontend": False}

    def dev_prompt(layer: str, n: int, full_context: str, fb_section: str, key: str) -> str:
        if not briefed[layer]:
            briefed[layer] = True
            return f"""## Execution Context (attempt {n})
- Branch: `{branch_name}`
{full_context}{fb_section}{resume_context(key)}"""
        return f"""## Retry (attempt {n})
Your previous changes are still on `{branch_name}`. Fix the issues below without
redoing finished work, then report what you changed in this attempt.{fb_section}{resume_context(key)}"""

    feedback = ""
    review_report = None
    qa_green_report = None

    for attempt in range(max_retries + 1):
        n = attempt + 1
        fb_section = f"\n- Priority fixes from previous review:\n{feedback}" if feedback else ""

        # 3. Backend & Frontend Developers
        enter_phase(f"Develop (attempt {n})")
        backend_report = "Skipped (no backend scope)."
        if backend_agent is not None:
            key = f"backend:{attempt}"
            res = await run_step(
                key,
                f"Backend Developer (attempt {n})",
                lambda: backend_agent(
                    dev_prompt(
                        "backend",
                        n,
                        f"- Spec:\n{spec_block}\n- Architecture Plan:\n{plan_block}\n"
                        f"- QA Red Report:\n{qa_red_report}",
                        fb_section,
                        key,
                    ),
                    schema=REPORT_SCHEMA,
                ),
            )
            backend_report = res["report"]
            mark_done(f"backend (attempt {n})")
            log("Backend:", backend_report[:240])

        frontend_report = "Skipped (no frontend scope)."
        if frontend_agent is not None:
            key = f"frontend:{attempt}"
            res = await run_step(
                key,
                f"Frontend Developer (attempt {n})",
                lambda: frontend_agent(
                    dev_prompt(
                        "frontend",
                        n,
                        f"- Spec:\n{spec_block}\n- Architecture Plan:\n{plan_block}\n"
                        f"- QA Red Report:\n{qa_red_report}",
                        f"\n- Backend Report (this attempt):\n{backend_report}{fb_section}",
                        key,
                    ),
                    schema=REPORT_SCHEMA,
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
        task_files_block = "\n".join(f"  - {f}" for f in all_task_files(base_branch)) or "  (none)"
        review_report = await run_step(
            f"review:{attempt}",
            f"Code Review Agent #{n}",
            lambda: agent(
                f"""{playbook("code-review.md")}

## Execution Context
- Branch: `{branch_name}`
- Base branch: `{base_branch}`
- Task files (authoritative list, includes new untracked files that `git diff` does not show):
{task_files_block}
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

    # 6. Atomic commit plan (agent) -> commit & push (deterministic), PR description, PR creation, Jira comment
    enter_phase("Commit, PR & Jira")
    all_passed = bool(review_report and review_report["passed"]) and (
        True if not run_qa else bool(qa_green_report and qa_green_report["passed"])
    )
    pr_title = f"{f'[{jira_key}] ' if jira_key else ''}{default_branch_type}: {spec['title']}"
    commit_type = COMMIT_TYPES.get(default_branch_type, "feat")
    fallback_subject = f"{commit_type}: {spec['title']}"

    pr_agent = agent(playbook("pr.md"), role="PR Agent", model="flash")

    pending_files = [f for f in working_task_files() if not is_sensitive(f)]
    planned_commits: list[dict] | None = None
    if pending_files:
        file_list_md = "\n".join(f"- `{f}`" for f in pending_files)
        plan_result = await run_step(
            "commit_plan",
            "PR Agent",
            lambda: pr_agent(
                f"""## Phase 0: Atomic commit plan
Group ALL pending task files below into **atomic Conventional Commits** by logical scope
(do NOT put unrelated layers or tests together with implementation unless they are strictly inseparable).
Use `<type>(<scope>): <concise summary>` where `<type>` is one of:
`feat`, `fix`, `refactor`, `test`, `chore`, `docs`, `style`, `perf`, `build`, `ci`.
Do NOT run any git write command; return only the JSON plan.

- Branch: `{branch_name}`
- Jira key: `{jira_label}`
- Pending task files:
{file_list_md}
- Spec:
{spec_block}
- Code Review Report: {json.dumps(review_report, ensure_ascii=False)}{resume_context("commit_plan")}""",
                schema=with_human(
                    {
                        "type": "object",
                        "properties": {
                            "commits": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "message": {"type": "string"},
                                        "files": {
                                            "type": "array",
                                            "items": {"type": "string"},
                                        },
                                    },
                                    "required": ["message", "files"],
                                },
                            }
                        },
                        "required": ["commits"],
                    }
                ),
            ),
        )
        planned_commits = plan_result.get("commits") or []

    pushed = commit_and_push(branch_name, base_branch, fallback_subject, jira_key, planned_commits)
    notes: list[str] = []
    if pushed["blocked"]:
        notes.append("Not committed (sensitive file names): " + ", ".join(pushed["blocked"]))
    mark_done("commit + push")

    pr_context = f"""- Branch: `{branch_name}`
- Base branch: `{base_branch}`
- Draft PR (`all_passed={all_passed}`): {not all_passed}
- PR Title: `{pr_title}`
- Jira key: `{jira_label}`
- Spec:
{spec_block}
- QA Green Report: {json.dumps(qa_green_report, ensure_ascii=False)}
- Code Review Report: {json.dumps(review_report, ensure_ascii=False)}"""

    summary = await run_step(
        "pr_summary",
        "PR Agent",
        lambda: pr_agent(
            f"""## Phase 1: PR description
The changes are already committed and pushed. Inspect them with
`git diff --stat origin/{base_branch}...HEAD` and `git diff origin/{base_branch}...HEAD`.
{pr_context}{resume_context("pr_summary")}""",
            schema=with_human(
                {
                    "type": "object",
                    "properties": {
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
                        "pr_body": {"type": "string"},
                    },
                    "required": ["overview", "file_summaries", "pr_body"],
                }
            ),
        ),
    )
    if not summary["pr_body"].strip():
        raise RuntimeError("PR Agent returned an empty PR body.")

    pr_url = (ck["results"].get("pr_open") or {}).get("pr_url")
    if not pr_url:
        pr_url = open_or_get_pr(branch_name, base_branch, pr_title, summary["pr_body"],
                                draft=not all_passed)
        ck["results"]["pr_open"] = {"pr_url": pr_url}
        save_ck()
    mark_done(f"pr opened ({pr_url})")
    log("PR:", pr_url)

    jira_comment_posted = False
    if jira_key:
        file_lines = "\n".join(f"- {s['file']}: {s['reason']}" for s in summary["file_summaries"])
        jira = await run_step(
            "jira",
            "PR Agent",
            lambda: pr_agent(
                f"""## Phase 2: Jira comment
- Jira key: `{jira_key}`
- PR URL: {pr_url}
- Overview: {summary["overview"]}
- Per-file summary:
{file_lines}{resume_context("jira")}""",
                schema=with_human(
                    {
                        "type": "object",
                        "properties": {
                            "jira_comment_posted": {"type": "boolean"},
                            "notes": {"type": "string"},
                        },
                        "required": ["jira_comment_posted"],
                    }
                ),
            ),
        )
        jira_comment_posted = bool(jira["jira_comment_posted"])
        if jira.get("notes"):
            notes.append(jira["notes"])
        mark_done("jira comment")

    log("Tokens used (pipeline):", tokens_used(scope))
    return {
        "pr_url": pr_url,
        "jira_comment_posted": jira_comment_posted,
        "overview": summary["overview"],
        "file_summaries": summary["file_summaries"],
        "notes": " | ".join(notes),
    }


try:
    result = await with_budget(
        pipeline,
        max_tokens=budget["max_tokens"],
        max_agents=budget["max_agents"],
        max_seconds=budget["max_seconds"],
    )
    CHECKPOINT.unlink(missing_ok=True)
    print(json.dumps(result, ensure_ascii=False, indent=2))
except HumanActionRequired as exc:
    print_waiting(exc)
except BudgetExceeded as exc:
    print_paused(exc)
except Exception as exc:
    print_paused(exc)
