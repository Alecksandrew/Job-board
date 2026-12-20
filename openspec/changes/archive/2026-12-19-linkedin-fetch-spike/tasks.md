# Tasks

## 1. Environment Configuration

- [x] 1.1 Extend `apps/api/src/config/env.validation.ts` with optional `SPIKE_SECRET` (trimmed non-empty string when set) and `LINKEDIN_SPIKE_INTERVAL_MS` (positive integer coerced from string, default `300000`) and update `apps/api/.env.example`; verify with `npm run typecheck`.

## 2. LinkedIn Probe Service

- [x] 2.1 Create `apps/api/src/linkedin-spike/linkedin-spike.service.ts` implementing `runProbe(trigger: "scheduler" | "manual")`: performs a single unauthenticated HTTP GET to `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=frontend&location=Brazil&f_WT=2&start=0` with browser-like headers and a 15-second `AbortSignal.timeout(15_000)`, computes `durationMs`, `contentLength`, `jobCardCount`, `jobsDetected`, and block/authwall `hint`, catches network/timeout errors without throwing, and emits a single structured JSON log line (`event: "linkedin_spike_probe"`) to stdout via NestJS `Logger`; verify with `npm run typecheck`.

## 3. Scheduler & Manual Trigger Endpoint

- [x] 3.1 Create `apps/api/src/linkedin-spike/linkedin-spike.scheduler.ts` implementing `OnModuleInit` and `OnModuleDestroy`: when `SCHEDULER_ENABLED=true`, runs an initial probe and schedules subsequent runs every `LINKEDIN_SPIKE_INTERVAL_MS` (default 5 minutes) with an in-memory `isRunning` guard to skip overlapping executions, and clears the timer on shutdown; verify by booting `apps/api` locally with `SCHEDULER_ENABLED=true` and a short `LINKEDIN_SPIKE_INTERVAL_MS` and observing structured logs on stdout.
- [x] 3.2 Create `apps/api/src/linkedin-spike/linkedin-spike.controller.ts` exposing `POST /api/spike/linkedin` with `x-spike-secret` validation using `crypto.timingSafeEqual` against `SPIKE_SECRET` (returning `503` when `SPIKE_SECRET` is unset, `401` when missing/invalid, and `200` with the probe telemetry JSON when authorized); verify all three responses (`503`, `401`, `200`) locally via `curl`.
- [x] 3.3 Create `apps/api/src/linkedin-spike/linkedin-spike.module.ts` and register `LinkedinSpikeModule` in `apps/api/src/app.module.ts`; verify the API builds cleanly with `npm run build --workspace=apps/api`.

## 4. Documentation & Verification

- [x] 4.1 Update `README.md` with instructions for configuring and triggering the temporary `KAN-97` LinkedIn spike on Render (`SCHEDULER_ENABLED`, `SPIKE_SECRET`, `POST /api/spike/linkedin`) and a results/decision table placeholder (HTTP simples vs Playwright vs API agregadora); verify the documented `curl` command matches the implemented route and header.
- [x] 4.2 Run full workspace verification from the repo root (`npm run lint`, `npm run typecheck`, `npm run build --workspace=apps/api`) and confirm zero errors.

## Workflow follow-up

- Deploy to Render, configure `SCHEDULER_ENABLED=true` and `SPIKE_SECRET`, and observe `linkedin_spike_probe` logs over ~24 hours.
- Fill in the 24-hour metrics and collection strategy decision in `README.md` (acceptance criterion for `KAN-97`).
- Remove `apps/api/src/linkedin-spike/`, its `AppModule` import, and spike env vars once the `KAN-97` decision is recorded.
