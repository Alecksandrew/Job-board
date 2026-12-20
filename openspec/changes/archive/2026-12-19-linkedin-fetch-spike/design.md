# Design

## Context

`apps/api` is a NestJS 12 (`@nestjs/common` ^12.6.3) TypeScript API deployed on Render (completed in `KAN-94`) with `ConfigModule` + Zod environment validation (`apps/api/src/config/env.validation.ts`) and an existing `SCHEDULER_ENABLED` boolean flag (currently logged at bootstrap, default `false`). A keep-alive ping is already configured on `cron-job.org` (`KAN-96`) so the Render instance stays awake.

See `proposal.md` for motivation (`KAN-78` / `KAN-97`) and `specs/linkedin-fetch-spike/spec.md` for normative behavior.

## Goals / Non-Goals

**Goals:**
- Validate LinkedIn public guest job search (`keywords=frontend`, `location=Brazil`, `f_WT=2`, `start=0`) from Render's IP over 24 hours with minimal footprint.
- Keep the spike isolated in a single module (`apps/api/src/linkedin-spike/`) with zero new npm dependencies so teardown after `KAN-97` is trivial.
- Emit structured JSON-friendly logs to stdout for easy inspection and aggregation in Render logs.
- Prevent unauthenticated public abuse of the manual trigger endpoint and prevent overlapping LinkedIn requests.

**Non-Goals:**
- Full HTML parsing of job titles, companies, descriptions, or URLs.
- Persisting jobs or spike runs in PostgreSQL / Prisma.
- Playwright/headless browser automation or third-party aggregator API integration (those are decision outcomes of this spike).
- Authentication via LinkedIn accounts or cookies (explicitly prohibited by `KAN-97`).

## Decisions

### 1. Target URL & Job Detection Heuristic
- **Choice**: Use LinkedIn's public guest search endpoint:
  `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=frontend&location=Brazil&f_WT=2&start=0`
  with standard browser-like `User-Agent`, `Accept: text/html,application/xhtml+xml`, and `Accept-Language: pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7` headers, and a 15-second `AbortSignal.timeout(15_000)`.
- **Detection heuristic**: Count job card markers in the HTML body (e.g., matches of `data-entity-urn="urn:li:jobPosting:` or `class="base-card`) without introducing an HTML parser dependency (`cheerio`). Set `jobsDetected = httpStatus === 200 && jobCardCount > 0`. Also check for common authwall/block indicators (e.g., `authwall` or `security verification`) to include a short `hint` field in logs when `jobsDetected` is `false`.
- **Alternatives considered**:
  - Adding `cheerio` now: rejected because `KAN-97` explicitly warns not to invest in a parser before confirming Render IP reachability.
  - Hitting `/jobs/search` full page instead of `/jobs-guest/jobs/api/seeMoreJobPostings/search`: rejected because the guest endpoint returns smaller, cleaner HTML fragments specifically for job cards and is the standard lightweight HTTP probe target.

### 2. In-Process Scheduling without `@nestjs/schedule`
- **Choice**: Implement `OnModuleInit` and `OnModuleDestroy` in `LinkedinSpikeScheduler` using Node's native `setInterval` (default `300_000` ms = 5 minutes, overridable via `LINKEDIN_SPIKE_INTERVAL_MS` for local testing) gated by `SCHEDULER_ENABLED === true`, plus an in-memory `isRunning` guard to skip overlapping runs.
- **Alternatives considered**:
  - Installing `@nestjs/schedule`: rejected for this disposable spike to avoid adding a dependency (and checking peer compatibility with NestJS 12) that would need to be evaluated/cleaned up if the spike pivots to an external aggregator or separate worker. Native `setInterval` + `clearInterval` on shutdown is ~25 lines and zero dependencies.
  - Calling `fetch` immediately on boot vs waiting 5 minutes: run the first probe shortly after startup (or immediately on `onModuleInit` via `void this.runScheduled()`) so deployment verification in Render logs is immediate instead of waiting 5 minutes.

### 3. Secret-Protected Manual Trigger Endpoint
- **Choice**: Expose `POST /api/spike/linkedin` in `LinkedinSpikeController` checking header `x-spike-secret` against `SPIKE_SECRET` from `ConfigService`. Use `crypto.timingSafeEqual` on SHA-256 digests (or equal-length buffers) to avoid timing leaks.
  - If `SPIKE_SECRET` is unset/empty → return `503 Service Unavailable` (fail-closed, safe default for local dev/CI where secret is omitted).
  - If header is missing or mismatched → return `401 Unauthorized`.
  - If matched → run `LinkedinSpikeService.runProbe("manual")` and return the telemetry JSON with HTTP `200`.
- **Alternatives considered**:
  - Making `SPIKE_SECRET` mandatory in `env.validation.ts`: rejected because CI and local dev without the spike shouldn't fail to boot.

### 4. Structured Stdout Logging
- **Choice**: Use NestJS `Logger` (`new Logger(LinkedinSpikeService.name)`) to emit a single structured JSON payload per run (`JSON.stringify({ event: "linkedin_spike_probe", timestamp, trigger, url, status, durationMs, jobsDetected, jobCardCount, contentLength, hint, error })`). Use `logger.log` when `jobsDetected === true` and `logger.warn` when blocked/failed/empty.
- **Rationale**: Render's log stream captures stdout/stderr verbatim; a consistent `event: "linkedin_spike_probe"` key makes filtering 24h of logs straightforward.

## Risks / Trade-offs

- **[LinkedIn IP block / HTTP 429 or 999 on Render shared IPs]** → Expected primary risk being tested by this spike; low volume (12 req/hr) minimizes impact, and non-200 responses are caught and logged cleanly without crashing the API.
- **[Render free tier spin-down interrupts in-process timer]** → Already mitigated by `cron-job.org` keep-alive from `KAN-96`; additionally, `POST /api/spike/linkedin` can be called manually if needed.
- **[Heuristic false negatives if LinkedIn changes guest HTML class names]** → Logged `contentLength` and `httpStatus` alongside `jobCardCount` let us immediately spot HTTP 200 responses that returned markup with unexpected selectors.
- **[Forgotten temporary spike left running in production]** → Isolated in `apps/api/src/linkedin-spike/` with an explicit removal checklist in `tasks.md` and `README.md` per `KAN-97`.

## Migration Plan

1. Merge and deploy to Render.
2. In Render environment variables, set `SCHEDULER_ENABLED=true` and `SPIKE_SECRET=<random-secret>`.
3. Verify immediately via `POST /api/spike/linkedin` with `x-spike-secret` and inspect Render logs.
4. Observe Render logs over ~24 hours; record findings and decision (HTTP simples vs Playwright vs API agregadora) in `README.md`.
5. Teardown (follow-up after observation): set `SCHEDULER_ENABLED=false`, remove `SPIKE_SECRET`, delete `apps/api/src/linkedin-spike/`, and remove its imports/env vars.
