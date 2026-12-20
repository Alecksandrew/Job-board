# linkedin-fetch-spike Specification

## Purpose

Provides a temporary, low-volume unauthenticated HTTP probe against LinkedIn's public job search for remote frontend positions in Brazil so the team can measure reachability, latency, and listing availability from production infrastructure before building a full scraper.

## Requirements

### Requirement: Unauthenticated LinkedIn remote frontend Brazil search probe
The system SHALL perform a single unauthenticated HTTP GET request to LinkedIn's public guest job search endpoint filtered for remote frontend roles in Brazil (`keywords=frontend`, `location=Brazil`, `f_WT=2`, `start=0`), enforcing a request timeout and sending standard browser-like HTTP headers without any session cookies or user credentials.

#### Scenario: Successful probe returning job listings
- **WHEN** the probe executes and LinkedIn responds with HTTP 200 containing public job card markup
- **THEN** the probe completes within the timeout and reports `jobsDetected: true` along with the HTTP status code, response latency in milliseconds, response byte size, and estimated job card count

#### Scenario: Probe blocked or rate-limited by LinkedIn
- **WHEN** the probe executes and LinkedIn responds with a non-200 HTTP status (such as 429 or 999) or an authwall/empty HTML payload
- **THEN** the probe does not crash the API process and reports `jobsDetected: false` along with the received HTTP status code, response latency in milliseconds, and response byte size

#### Scenario: Network error or timeout during probe
- **WHEN** the probe request fails due to a network error or exceeds the configured timeout
- **THEN** the probe catches the failure without crashing the API process and reports `status: null`, `jobsDetected: false`, elapsed latency in milliseconds, and the error reason

### Requirement: Scheduled 5-minute probe execution
The system SHALL automatically execute the LinkedIn search probe every 5 minutes (configurable via environment override) when `SCHEDULER_ENABLED` is `true`, and SHALL NOT start the periodic timer when `SCHEDULER_ENABLED` is `false`.

#### Scenario: Scheduler enabled starts periodic probe
- **WHEN** the API starts with `SCHEDULER_ENABLED=true`
- **THEN** the system schedules the probe to run every 5 minutes and stops the timer cleanly on application shutdown

#### Scenario: Scheduler disabled does not run periodic probe
- **WHEN** the API starts with `SCHEDULER_ENABLED=false`
- **THEN** no periodic LinkedIn probe runs automatically

#### Scenario: Overlapping execution prevention
- **WHEN** a scheduled interval fires while a previous probe execution is still in progress
- **THEN** the overlapping scheduled trigger is skipped and logged rather than issuing a concurrent request to LinkedIn

### Requirement: Secret-protected manual trigger endpoint
The system SHALL expose `POST /api/spike/linkedin` protected by a shared secret configured in `SPIKE_SECRET` and supplied via the `x-spike-secret` request header, returning the probe telemetry payload as JSON when authorized.

#### Scenario: Authorized manual trigger
- **WHEN** a client sends `POST /api/spike/linkedin` with an `x-spike-secret` header matching `SPIKE_SECRET`
- **THEN** the system executes one probe run with trigger source `manual` and responds with HTTP 200 and the JSON probe result

#### Scenario: Missing or invalid secret header
- **WHEN** a client sends `POST /api/spike/linkedin` without `x-spike-secret` or with a value that does not match `SPIKE_SECRET`
- **THEN** the system rejects the request with HTTP 401 Unauthorized and does not call LinkedIn

#### Scenario: Endpoint disabled when secret is not configured
- **WHEN** `SPIKE_SECRET` is unset or empty and a client sends `POST /api/spike/linkedin`
- **THEN** the system rejects the request with HTTP 503 Service Unavailable and does not call LinkedIn

### Requirement: Structured stdout telemetry logging
The system SHALL emit a structured log entry to stdout for every probe execution containing timestamp, trigger source (`scheduler` or `manual`), HTTP status code (or `null` on network failure), latency in milliseconds, `jobsDetected` boolean, detected job count, response byte length, and any error message.

#### Scenario: Scheduled run emits structured telemetry
- **WHEN** the 5-minute scheduler completes a probe run
- **THEN** a single structured log line is written to stdout with `trigger: "scheduler"` and all telemetry fields so results can be reviewed in Render logs

#### Scenario: Manual run emits structured telemetry
- **WHEN** an authorized `POST /api/spike/linkedin` request completes a probe run
- **THEN** a single structured log line is written to stdout with `trigger: "manual"` and all telemetry fields
