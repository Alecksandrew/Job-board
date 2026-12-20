import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { validateEnv } from "./config/env.validation";
import { HealthModule } from "./health/health.module";
import { LinkedinSpikeModule } from "./linkedin-spike/linkedin-spike.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [".env", "apps/api/.env"],
      validate: validateEnv,
    }),
    PrismaModule,
    HealthModule,
    LinkedinSpikeModule,
  ],
})
export class AppModule {}
