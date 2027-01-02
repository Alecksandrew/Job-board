import { z } from "zod";

function parseCorsOrigins(raw: string): string[] {
  return raw
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin.length > 0);
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function isHttpOrigin(origin: string): boolean {
  const url = parseHttpUrl(origin);
  return url !== null && url.origin === origin;
}

function isHttpUrl(raw: string): boolean {
  return parseHttpUrl(raw) !== null;
}

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z
    .string({ error: "DATABASE_URL is required" })
    .trim()
    .min(1, "DATABASE_URL cannot be empty"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform(parseCorsOrigins)
    .refine((origins) => origins.length > 0, "CORS_ORIGINS must include at least one origin")
    .refine(
      (origins) => origins.every(isHttpOrigin),
      "CORS_ORIGINS must contain valid http(s) origins without paths",
    ),
  SCHEDULER_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  SUPABASE_URL: z
    .string({ error: "SUPABASE_URL is required" })
    .trim()
    .min(1, "SUPABASE_URL cannot be empty")
    .refine(isHttpUrl, "SUPABASE_URL must be a valid http(s) URL")
    .transform((url) => url.replace(/\/+$/, "")),
  SUPABASE_JWT_AUDIENCE: z
    .string()
    .trim()
    .min(1, "SUPABASE_JWT_AUDIENCE cannot be empty")
    .default("authenticated"),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("\n");

    throw new Error(`Invalid environment variables:\n${details}`);
  }

  return result.data;
}
