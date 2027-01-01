import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateEnv } from "../src/config/env.validation";

const BASE_ENV = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/job_board",
  SUPABASE_URL: "https://example.supabase.co",
};

function expectEnvError(config: Record<string, unknown>, expectedKey: string): Error {
  try {
    validateEnv(config);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("Invalid environment variables:");
    expect((error as Error).message).toContain(expectedKey);
    return error as Error;
  }

  throw new Error(`Expected validateEnv to throw for ${expectedKey}`);
}

describe("validateEnv SUPABASE_URL", () => {
  it.each([
    { label: "omitted", config: { DATABASE_URL: BASE_ENV.DATABASE_URL } },
    { label: "explicitly undefined", config: { ...BASE_ENV, SUPABASE_URL: undefined } },
    { label: "empty string", config: { ...BASE_ENV, SUPABASE_URL: "" } },
    { label: "whitespace only", config: { ...BASE_ENV, SUPABASE_URL: "   \t  " } },
    { label: "non-URL string", config: { ...BASE_ENV, SUPABASE_URL: "not-a-url" } },
    { label: "ftp scheme", config: { ...BASE_ENV, SUPABASE_URL: "ftp://example.supabase.co" } },
    { label: "javascript scheme", config: { ...BASE_ENV, SUPABASE_URL: "javascript:alert(1)" } },
  ])("throws a clear validation error when SUPABASE_URL is $label", ({ config }) => {
    expectEnvError(config, "SUPABASE_URL");
  });

  it("accepts a valid https URL", () => {
    const env = validateEnv(BASE_ENV);

    expect(env.SUPABASE_URL).toBe("https://example.supabase.co");
  });

  it("accepts a valid http URL for local testing", () => {
    const env = validateEnv({
      ...BASE_ENV,
      SUPABASE_URL: "http://127.0.0.1:54321",
    });

    expect(env.SUPABASE_URL).toBe("http://127.0.0.1:54321");
  });

  it.each([
    {
      label: "single trailing slash",
      input: "https://example.supabase.co/",
      expected: "https://example.supabase.co",
    },
    {
      label: "multiple trailing slashes",
      input: "https://example.supabase.co///",
      expected: "https://example.supabase.co",
    },
    {
      label: "surrounding whitespace and trailing slashes",
      input: "  https://example.supabase.co//  ",
      expected: "https://example.supabase.co",
    },
  ])("normalizes SUPABASE_URL with $label", ({ input, expected }) => {
    const env = validateEnv({ ...BASE_ENV, SUPABASE_URL: input });

    expect(env.SUPABASE_URL).toBe(expected);
  });
});

describe("validateEnv SUPABASE_JWT_AUDIENCE", () => {
  it('defaults to "authenticated" when omitted', () => {
    const env = validateEnv(BASE_ENV);

    expect(env.SUPABASE_JWT_AUDIENCE).toBe("authenticated");
  });

  it('defaults to "authenticated" when explicitly undefined', () => {
    const env = validateEnv({ ...BASE_ENV, SUPABASE_JWT_AUDIENCE: undefined });

    expect(env.SUPABASE_JWT_AUDIENCE).toBe("authenticated");
  });

  it("trims a custom audience value", () => {
    const env = validateEnv({ ...BASE_ENV, SUPABASE_JWT_AUDIENCE: "  custom-audience  " });

    expect(env.SUPABASE_JWT_AUDIENCE).toBe("custom-audience");
  });

  it.each([
    { label: "empty string", value: "" },
    { label: "whitespace only", value: "   \t  " },
  ])("rejects $label SUPABASE_JWT_AUDIENCE", ({ value }) => {
    expectEnvError({ ...BASE_ENV, SUPABASE_JWT_AUDIENCE: value }, "SUPABASE_JWT_AUDIENCE");
  });
});

describe("apps/api/.env.example Supabase Auth documentation", () => {
  it("documents SUPABASE_URL and SUPABASE_JWT_AUDIENCE with valid placeholder values", () => {
    const envExamplePath = resolve(__dirname, "../.env.example");
    const content = readFileSync(envExamplePath, "utf8");
    const supabaseUrlMatch = content.match(/^SUPABASE_URL=(.+)$/m);
    const audienceMatch = content.match(/^SUPABASE_JWT_AUDIENCE=(.+)$/m);

    const supabaseUrl = supabaseUrlMatch?.[1]?.trim();
    const audience = audienceMatch?.[1]?.trim();

    expect(supabaseUrl).toBeDefined();
    expect(audience).toBeDefined();

    const env = validateEnv({
      DATABASE_URL: BASE_ENV.DATABASE_URL,
      SUPABASE_URL: supabaseUrl,
      SUPABASE_JWT_AUDIENCE: audience,
    });

    expect(env.SUPABASE_URL).toBe("https://your-project.supabase.co");
    expect(env.SUPABASE_JWT_AUDIENCE).toBe("authenticated");
  });
});
