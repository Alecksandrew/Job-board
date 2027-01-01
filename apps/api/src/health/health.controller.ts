import { Controller, Get } from "@nestjs/common";
import { Public } from "../auth/public.decorator";

@Public()
@Controller("health")
export class HealthController {
  @Get()
  check(): { status: string; timestamp: string } {
    return {
      status: "ok",
      timestamp: new Date().toISOString(),
    };
  }
}
