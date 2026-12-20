import { Module } from "@nestjs/common";
import { LinkedinSpikeController } from "./linkedin-spike.controller";
import { LinkedinSpikeScheduler } from "./linkedin-spike.scheduler";
import { LinkedinSpikeService } from "./linkedin-spike.service";

@Module({
  controllers: [LinkedinSpikeController],
  providers: [LinkedinSpikeService, LinkedinSpikeScheduler],
})
export class LinkedinSpikeModule {}
