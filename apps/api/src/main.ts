import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import type { Env } from "./config/env.validation";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api");

  const configService = app.get(ConfigService<Env, true>);
  const port = configService.get("PORT", { infer: true });
  const corsOrigins = configService.get("CORS_ORIGINS", { infer: true });
  const schedulerEnabled = configService.get("SCHEDULER_ENABLED", { infer: true });

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });

  await app.listen(port);

  const logger = new Logger("Bootstrap");
  logger.log(
    `API listening on http://localhost:${port}/api (cors=${corsOrigins.join(",")}, scheduler=${schedulerEnabled})`,
  );
}

void bootstrap();
