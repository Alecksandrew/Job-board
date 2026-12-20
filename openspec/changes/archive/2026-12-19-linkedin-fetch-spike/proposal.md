# Proposal

## Why

Before investing in a full LinkedIn parser and job persistence pipeline (Epic `KAN-78`, task `KAN-97`), we must validate whether simple unauthenticated HTTP requests to LinkedIn's public job search work reliably from Render's production IP over a 24-hour window without being blocked or rate-limited. Running a lightweight, disposable probe every 5 minutes (plus a secret-protected manual trigger) gives us concrete data—HTTP status codes, latency, and job-listing detection—to decide between simple HTTP, Playwright, or an aggregator API.

## What Changes

- Add a temporary, isolated `LinkedinSpikeModule` in `apps/api` that performs a single unauthenticated HTTP GET request to LinkedIn's public guest jobs search endpoint for remote frontend jobs in Brazil (`keywords=frontend`, `location=Brazil`, `f_WT=2`, `start=0`).
- Add an in-process scheduler in `LinkedinSpikeModule` that runs the probe every 5 minutes when `SCHEDULER_ENABLED=true`, with overlap protection so concurrent runs cannot stack.
- Expose a temporary secret-protected manual trigger endpoint (`POST /api/spike/linkedin`) guarded by a shared secret (`SPIKE_SECRET` via `x-spike-secret` header) so the probe can be triggered on demand without exposing the Render IP to public abuse.
- Log structured probe results (trigger source, HTTP status, latency in ms, whether job listings were detected, detected card count, response byte length, and error details if any) to stdout for Render log inspection.
- Extend `apps/api` environment validation (`env.validation.ts` and `.env.example`) with optional `SPIKE_SECRET` (and optional `LINKEDIN_SPIKE_INTERVAL_MS` override defaulting to 5 minutes).
- Document spike execution instructions and a placeholder section in `README.md` for recording the 24-hour results and final collection strategy decision (per `KAN-97`), with a clear teardown checklist to remove the spike once concluded.

## Capabilities

### New Capabilities

- `linkedin-fetch-spike`: Temporary unauthenticated LinkedIn public job search probe for remote frontend jobs in Brazil, supporting scheduled 5-minute execution (gated by `SCHEDULER_ENABLED`), secret-protected manual triggering, and structured stdout telemetry.

### Modified Capabilities

<!-- None: no existing capabilities in openspec/specs/. -->

## Impact

- **Affected code**: `apps/api/src/linkedin-spike/` (new isolated module), `apps/api/src/app.module.ts`, `apps/api/src/config/env.validation.ts`, `apps/api/.env.example`, `README.md`.
- **Dependencies**: None (uses Node.js built-in `fetch`, `AbortSignal.timeout`, `node:crypto`, and existing NestJS `@nestjs/common` / `@nestjs/config`).
- **Database**: No schema or migration changes (results are logged to stdout only).
- **External systems**: Sends low-volume (1 request every 5 minutes = 12 req/hour) unauthenticated HTTP GET requests to `www.linkedin.com` public guest job search; respects `KAN-97` guidance to never use a logged-in account and to keep volume low.
