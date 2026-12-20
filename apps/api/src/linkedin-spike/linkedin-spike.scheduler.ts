import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation";
import { LinkedinSpikeService } from "./linkedin-spike.service";

@Injectable()
export class LinkedinSpikeScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LinkedinSpikeScheduler.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly linkedinSpikeService: LinkedinSpikeService,
  ) {}

  onModuleInit(): void {
    const schedulerEnabled = this.configService.get("SCHEDULER_ENABLED", { infer: true });
    if (!schedulerEnabled) {
      this.logger.log("LinkedIn spike scheduler is disabled (SCHEDULER_ENABLED=false)");
      return;
    }

    const intervalMs = this.configService.get("LINKEDIN_SPIKE_INTERVAL_MS", { infer: true });
    this.logger.log(`LinkedIn spike scheduler enabled (intervalMs=${intervalMs})`);

    void this.runScheduled();
    this.timer = setInterval(() => {
      void this.runScheduled();
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.logger.log("LinkedIn spike scheduler stopped");
    }
  }

  private async runScheduled(): Promise<void> {
    if (this.isRunning) {
      this.logger.warn(
        JSON.stringify({
          event: "linkedin_spike_probe_skipped",
          reason: "previous_run_in_progress",
          timestamp: new Date().toISOString(),
        }),
      );
      return;
    }

    this.isRunning = true;
    try {
      await this.linkedinSpikeService.runProbe("scheduler");
    } finally {
      this.isRunning = false;
    }
  }
}
