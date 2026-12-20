import { Injectable, Logger } from "@nestjs/common";

export type ProbeTrigger = "scheduler" | "manual";

export interface LinkedinProbeResult {
  timestamp: string;
  trigger: ProbeTrigger;
  url: string;
  status: number | null;
  durationMs: number;
  jobsDetected: boolean;
  jobCardCount: number;
  contentLength: number;
  hint: string | null;
  error: string | null;
}

const LINKEDIN_SEARCH_URL =
  "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?f_TPR=r300&start=0";

const REQUEST_TIMEOUT_MS = 15_000;

const REQUEST_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
};

function countJobCards(html: string): number {
  const urnMatches = html.match(/data-entity-urn="urn:li:jobPosting:/g);
  if (urnMatches && urnMatches.length > 0) {
    return urnMatches.length;
  }

  const cardMatches = html.match(/class="[^"]*\bbase-card\b[^"]*"/g);
  return cardMatches ? cardMatches.length : 0;
}

function detectHint(status: number, body: string, jobCardCount: number): string | null {
  if (status === 200 && jobCardCount > 0) {
    return null;
  }

  if (status === 429) {
    return "rate_limited";
  }

  if (status === 999) {
    return "linkedin_request_denied";
  }

  const lowerBody = body.toLowerCase();
  if (lowerBody.includes("authwall") || lowerBody.includes("uas/login")) {
    return "authwall";
  }

  if (lowerBody.includes("security verification") || lowerBody.includes("captcha")) {
    return "security_verification";
  }

  if (status !== 200) {
    return `http_${status}`;
  }

  if (body.trim().length === 0) {
    return "empty_body";
  }

  return "no_job_cards_found";
}

@Injectable()
export class LinkedinSpikeService {
  private readonly logger = new Logger(LinkedinSpikeService.name);

  async runProbe(trigger: ProbeTrigger): Promise<LinkedinProbeResult> {
    const startedAt = Date.now();
    const timestamp = new Date(startedAt).toISOString();

    try {
      const response = await fetch(LINKEDIN_SEARCH_URL, {
        method: "GET",
        headers: REQUEST_HEADERS,
        redirect: "follow",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const body = await response.text();
      const durationMs = Date.now() - startedAt;
      const contentLength = Buffer.byteLength(body, "utf8");
      const jobCardCount = response.status === 200 ? countJobCards(body) : 0;
      const jobsDetected = response.status === 200 && jobCardCount > 0;
      const hint = detectHint(response.status, body, jobCardCount);

      const result: LinkedinProbeResult = {
        timestamp,
        trigger,
        url: LINKEDIN_SEARCH_URL,
        status: response.status,
        durationMs,
        jobsDetected,
        jobCardCount,
        contentLength,
        hint,
        error: null,
      };

      this.logResult(result);
      return result;
    } catch (err: unknown) {
      const durationMs = Date.now() - startedAt;
      const errorMessage = err instanceof Error ? `${err.name}: ${err.message}` : String(err);

      const result: LinkedinProbeResult = {
        timestamp,
        trigger,
        url: LINKEDIN_SEARCH_URL,
        status: null,
        durationMs,
        jobsDetected: false,
        jobCardCount: 0,
        contentLength: 0,
        hint: "network_or_timeout_error",
        error: errorMessage,
      };

      this.logResult(result);
      return result;
    }
  }

  private logResult(result: LinkedinProbeResult): void {
    const line = JSON.stringify({
      event: "linkedin_spike_probe",
      ...result,
    });

    if (result.jobsDetected) {
      this.logger.log(line);
    } else {
      this.logger.warn(line);
    }
  }
}
