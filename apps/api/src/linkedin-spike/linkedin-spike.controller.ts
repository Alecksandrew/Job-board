import { createHash, timingSafeEqual } from "node:crypto";
import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation";
import { LinkedinSpikeService, type LinkedinProbeResult } from "./linkedin-spike.service";

function secretsMatch(provided: string, expected: string): boolean {
  const providedDigest = createHash("sha256").update(provided).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

@Controller("spike")
export class LinkedinSpikeController {
  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly linkedinSpikeService: LinkedinSpikeService,
  ) {}

  @Post("linkedin")
  @HttpCode(HttpStatus.OK)
  async triggerProbe(
    @Headers("x-spike-secret") providedSecret?: string,
  ): Promise<LinkedinProbeResult> {
    const expectedSecret = this.configService.get("SPIKE_SECRET", { infer: true });

    if (!expectedSecret) {
      throw new ServiceUnavailableException(
        "LinkedIn spike endpoint is disabled (SPIKE_SECRET is not configured)",
      );
    }

    if (!providedSecret || !secretsMatch(providedSecret, expectedSecret)) {
      throw new UnauthorizedException("Invalid or missing x-spike-secret header");
    }

    return this.linkedinSpikeService.runProbe("manual");
  }
}
