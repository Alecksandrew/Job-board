import "reflect-metadata";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Controller, Get, type INestApplication, Module, Req } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { NestFactory, Reflector } from "@nestjs/core";
import { SignJWT, exportJWK, generateKeyPair, type JWK, type KeyLike } from "jose";
import { AuthModule } from "../src/auth/auth.module";
import type { AuthenticatedRequest } from "../src/auth/auth.types";
import { JwtAuthGuard } from "../src/auth/jwt-auth.guard";
import { IS_PUBLIC_KEY, Public } from "../src/auth/public.decorator";
import { validateEnv, type Env } from "../src/config/env.validation";
import { HealthController } from "../src/health/health.controller";
import { HealthModule } from "../src/health/health.module";

const ES256_KID = "es256-test-key";
const RS256_KID = "rs256-test-key";
const DEFAULT_AUDIENCE = "authenticated";
const CUSTOM_AUDIENCE = "custom-api-aud";
const DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/job_board";

@Controller("protected")
class ProtectedController {
  @Get("me")
  getMe(@Req() req: AuthenticatedRequest): { user: AuthenticatedRequest["user"] } {
    return { user: req.user };
  }
}

@Public()
@Controller("public-class")
class PublicClassController {
  @Get("one")
  getOne(): { ok: boolean; route: string } {
    return { ok: true, route: "one" };
  }

  @Get("two")
  getTwo(): { ok: boolean; route: string } {
    return { ok: true, route: "two" };
  }
}

@Controller("mixed")
class MixedController {
  @Public()
  @Get("open")
  getOpen(): { ok: boolean; route: string } {
    return { ok: true, route: "open" };
  }

  @Get("locked")
  getLocked(@Req() req: AuthenticatedRequest): { user: AuthenticatedRequest["user"] } {
    return { user: req.user };
  }
}

interface JwksFixture {
  server: Server;
  baseUrl: string;
  issuer: string;
  es256PrivateKey: KeyLike;
  rs256PrivateKey: KeyLike;
  untrustedPrivateKey: KeyLike;
}

async function startJwksServer(): Promise<JwksFixture> {
  const es256 = await generateKeyPair("ES256");
  const rs256 = await generateKeyPair("RS256");
  const untrusted = await generateKeyPair("ES256");

  const es256Jwk: JWK = {
    ...(await exportJWK(es256.publicKey)),
    kid: ES256_KID,
    use: "sig",
    alg: "ES256",
  };
  const rs256Jwk: JWK = {
    ...(await exportJWK(rs256.publicKey)),
    kid: RS256_KID,
    use: "sig",
    alg: "RS256",
  };
  const jwksBody = JSON.stringify({ keys: [es256Jwk, rs256Jwk] });

  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/auth/v1/.well-known/jwks.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(jwksBody);
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    server,
    baseUrl,
    issuer: `${baseUrl}/auth/v1`,
    es256PrivateKey: es256.privateKey,
    rs256PrivateKey: rs256.privateKey,
    untrustedPrivateKey: untrusted.privateKey,
  };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function getClosedLocalUrl(): Promise<string> {
  const probe = createServer();
  await new Promise<void>((resolve) => {
    probe.listen(0, "127.0.0.1", () => resolve());
  });
  const address = probe.address() as AddressInfo;
  await closeServer(probe);
  return `http://127.0.0.1:${address.port}`;
}

async function createTestApp(rawEnv: Record<string, string | undefined>): Promise<{
  app: INestApplication;
  baseUrl: string;
}> {
  @Module({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        ignoreEnvVars: true,
        skipProcessEnv: true,
        validate: () => validateEnv(rawEnv),
      }),
      AuthModule,
      HealthModule,
    ],
    controllers: [ProtectedController, PublicClassController, MixedController],
  })
  class TestModule {}

  const app = await NestFactory.create(TestModule, { logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");

  const address = app.getHttpServer().address() as AddressInfo;
  return { app, baseUrl: `http://127.0.0.1:${address.port}` };
}

interface SignTokenOptions {
  privateKey: KeyLike | Uint8Array;
  alg: "ES256" | "RS256" | "HS256";
  kid?: string;
  issuer: string;
  audience?: string;
  sub?: string;
  claims?: Record<string, unknown>;
  issuedAt?: number;
  expiresAt?: number | string;
}

async function signJwt(options: SignTokenOptions): Promise<string> {
  const header = options.kid ? { alg: options.alg, kid: options.kid } : { alg: options.alg };
  const jwt = new SignJWT(options.claims ?? {})
    .setProtectedHeader(header)
    .setIssuer(options.issuer)
    .setAudience(options.audience ?? DEFAULT_AUDIENCE);

  if (options.sub !== undefined) {
    jwt.setSubject(options.sub);
  }

  if (options.issuedAt !== undefined) {
    jwt.setIssuedAt(options.issuedAt);
  } else {
    jwt.setIssuedAt();
  }

  jwt.setExpirationTime(options.expiresAt ?? "5m");

  return jwt.sign(options.privateKey);
}

function expectNonLeaky401(
  responseStatus: number,
  bodyText: string,
  secretFragments: string[] = [],
): void {
  expect(responseStatus).toBe(401);

  const parsed = JSON.parse(bodyText) as { statusCode?: unknown; message?: unknown };
  expect(parsed.statusCode).toBe(401);
  expect(typeof parsed.message).toBe("string");
  expect(bodyText).not.toMatch(/ECONNREFUSED|ERR_JWS|ERR_JWT|ERR_JWKS|node_modules|"stack"/i);
  expect(bodyText).not.toMatch(/\bat\s+\S+\s+\(/);

  for (const fragment of secretFragments) {
    expect(bodyText).not.toContain(fragment);
  }
}

describe("JwtAuthGuard and @Public() HTTP behavior", () => {
  const savedEnv = {
    DATABASE_URL: process.env.DATABASE_URL,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE,
    NODE_ENV: process.env.NODE_ENV,
    PORT: process.env.PORT,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    SCHEDULER_ENABLED: process.env.SCHEDULER_ENABLED,
  };

  let jwks: JwksFixture;
  let app: INestApplication;
  let apiUrl: string;
  let trailingSlashApp: INestApplication;
  let trailingSlashApiUrl: string;
  let customAudienceApp: INestApplication;
  let customAudienceApiUrl: string;
  let unreachableJwksApp: INestApplication;
  let unreachableJwksApiUrl: string;
  let unreachableBaseUrl: string;

  beforeAll(async () => {
    jwks = await startJwksServer();
    unreachableBaseUrl = await getClosedLocalUrl();

    const mainInstance = await createTestApp({
      DATABASE_URL,
      SUPABASE_URL: jwks.baseUrl,
    });
    app = mainInstance.app;
    apiUrl = mainInstance.baseUrl;

    const trailingSlashInstance = await createTestApp({
      DATABASE_URL,
      SUPABASE_URL: `${jwks.baseUrl}///`,
    });
    trailingSlashApp = trailingSlashInstance.app;
    trailingSlashApiUrl = trailingSlashInstance.baseUrl;

    const customAudienceInstance = await createTestApp({
      DATABASE_URL,
      SUPABASE_URL: jwks.baseUrl,
      SUPABASE_JWT_AUDIENCE: CUSTOM_AUDIENCE,
    });
    customAudienceApp = customAudienceInstance.app;
    customAudienceApiUrl = customAudienceInstance.baseUrl;

    const unreachableInstance = await createTestApp({
      DATABASE_URL,
      SUPABASE_URL: unreachableBaseUrl,
    });
    unreachableJwksApp = unreachableInstance.app;
    unreachableJwksApiUrl = unreachableInstance.baseUrl;
  });

  afterAll(async () => {
    await Promise.all([
      app?.close(),
      trailingSlashApp?.close(),
      customAudienceApp?.close(),
      unreachableJwksApp?.close(),
    ]);
    if (jwks?.server) {
      await closeServer(jwks.server);
    }
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it("rejects protected routes with 401 when Authorization header is missing", async () => {
    const response = await fetch(`${apiUrl}/api/protected/me`);
    const bodyText = await response.text();

    expectNonLeaky401(response.status, bodyText);
  });

  it.each([
    { label: "empty string", buildHeader: () => "" },
    { label: "whitespace only", buildHeader: () => "   " },
    { label: "Bearer without token", buildHeader: () => "Bearer" },
    { label: "Bearer with trailing spaces only", buildHeader: () => "Bearer   " },
    { label: "Basic scheme", buildHeader: (token: string) => `Basic ${token}` },
    { label: "missing scheme prefix", buildHeader: (token: string) => token },
    {
      label: "extra trailing segment",
      buildHeader: (token: string) => `Bearer ${token} extra`,
    },
    { label: "tab separator", buildHeader: (token: string) => `Bearer\t${token}` },
  ])("rejects malformed Authorization header ($label) with 401", async ({ buildHeader }) => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-123",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: buildHeader(token) },
    });
    const bodyText = await response.text();

    expectNonLeaky401(response.status, bodyText, [token]);
  });

  it("rejects JWT signed by an untrusted key with 401", async () => {
    const token = await signJwt({
      privateKey: jwks.untrustedPrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-123",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
  });

  it("rejects JWT with mismatched issuer with 401", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: "https://wrong-issuer.example.com/auth/v1",
      sub: "user-123",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
  });

  it("rejects JWT with mismatched audience with 401", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      audience: "wrong-audience",
      sub: "user-123",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
  });

  it("rejects expired JWT with 401", async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-123",
      issuedAt: nowSeconds - 600,
      expiresAt: nowSeconds - 60,
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
  });

  it.each([
    { label: "missing sub", sub: undefined },
    { label: "empty sub", sub: "" },
    { label: "whitespace-only sub", sub: "   " },
  ])("rejects JWT with $label with 401", async ({ sub }) => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub,
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
  });

  it("rejects symmetric HS256 JWT with 401", async () => {
    const secret = new TextEncoder().encode("symmetric-secret-that-must-never-verify-123456");
    const token = await signJwt({
      privateKey: secret,
      alg: "HS256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-123",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
  });

  it("rejects malformed non-JWT string with 401", async () => {
    const malformed = "not-a-valid-jwt-token";
    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${malformed}` },
    });
    expectNonLeaky401(response.status, await response.text(), [malformed]);
  });

  it("rejects JWT with unknown kid with 401", async () => {
    const token = await signJwt({
      privateKey: jwks.untrustedPrivateKey,
      alg: "ES256",
      kid: "unknown-kid",
      issuer: jwks.issuer,
      sub: "user-123",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
  });

  it("rejects request with 401 without leaking errors when JWKS endpoint is unreachable", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: `${unreachableBaseUrl}/auth/v1`,
      sub: "user-123",
    });

    const response = await fetch(`${unreachableJwksApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token, unreachableBaseUrl]);
  });

  it("allows valid ES256 JWT and populates request.user with sub, email, and role", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-es256",
      claims: { email: "es256@example.com", role: "authenticated" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        sub: "user-es256",
        email: "es256@example.com",
        role: "authenticated",
      },
    });
  });

  it("allows valid RS256 JWT and populates request.user", async () => {
    const token = await signJwt({
      privateKey: jwks.rs256PrivateKey,
      alg: "RS256",
      kid: RS256_KID,
      issuer: jwks.issuer,
      sub: "user-rs256",
      claims: { email: "rs256@example.com", role: "admin" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        sub: "user-rs256",
        email: "rs256@example.com",
        role: "admin",
      },
    });
  });

  it.each(["bearer", "BeArEr"])("accepts case-insensitive Bearer scheme (%s)", async (scheme) => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-case",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `${scheme} ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: { sub: "user-case" } });
  });

  it("omits absent, blank, and non-string optional email and role claims", async () => {
    const tokenWithoutOptionals = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-sub-only",
    });

    const subOnlyResponse = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${tokenWithoutOptionals}` },
    });
    expect(subOnlyResponse.status).toBe(200);
    const subOnlyBody = (await subOnlyResponse.json()) as { user: Record<string, unknown> };
    expect(subOnlyBody.user).toEqual({ sub: "user-sub-only" });
    expect("email" in subOnlyBody.user).toBe(false);
    expect("role" in subOnlyBody.user).toBe(false);

    const tokenWithInvalidOptionals = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-invalid-optionals",
      claims: { email: "   ", role: 42 },
    });

    const invalidOptResponse = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${tokenWithInvalidOptionals}` },
    });
    expect(invalidOptResponse.status).toBe(200);
    const invalidOptBody = (await invalidOptResponse.json()) as { user: Record<string, unknown> };
    expect(invalidOptBody.user).toEqual({ sub: "user-invalid-optionals" });
    expect("email" in invalidOptBody.user).toBe(false);
    expect("role" in invalidOptBody.user).toBe(false);

    // Direct guard check ensures properties are omitted rather than assigned undefined
    const configService = {
      get: (key: keyof Env) => (key === "SUPABASE_URL" ? jwks.baseUrl : DEFAULT_AUDIENCE),
    } as unknown as ConfigService<Env, true>;
    const guard = new JwtAuthGuard(new Reflector(), configService);
    const req: { headers: Record<string, string>; user?: Record<string, unknown> } = {
      headers: { authorization: `Bearer ${tokenWithInvalidOptionals}` },
    };
    const context = {
      getHandler: () => ProtectedController.prototype.getMe,
      getClass: () => ProtectedController,
      switchToHttp: () => ({ getRequest: () => req }),
    };

    const allowed = await guard.canActivate(context as never);
    expect(allowed).toBe(true);
    expect(Object.keys(req.user ?? {})).toEqual(["sub"]);
  });

  it("works when SUPABASE_URL has trailing slashes", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-trailing-slash",
    });

    const response = await fetch(`${trailingSlashApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: { sub: "user-trailing-slash" } });
  });

  it("enforces custom SUPABASE_JWT_AUDIENCE", async () => {
    const validCustomToken = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      audience: CUSTOM_AUDIENCE,
      sub: "user-custom-aud",
    });
    const defaultAudToken = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      audience: DEFAULT_AUDIENCE,
      sub: "user-default-aud",
    });

    const okResponse = await fetch(`${customAudienceApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${validCustomToken}` },
    });
    expect(okResponse.status).toBe(200);
    expect(await okResponse.json()).toEqual({ user: { sub: "user-custom-aud" } });

    const rejectedResponse = await fetch(`${customAudienceApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${defaultAudToken}` },
    });
    expectNonLeaky401(rejectedResponse.status, await rejectedResponse.text(), [defaultAudToken]);
  });

  it("allows GET /api/health with no token and with an invalid token", async () => {
    const noTokenResponse = await fetch(`${apiUrl}/api/health`);
    expect(noTokenResponse.status).toBe(200);
    const noTokenBody = (await noTokenResponse.json()) as { status: string; timestamp: string };
    expect(noTokenBody.status).toBe("ok");
    expect(typeof noTokenBody.timestamp).toBe("string");

    const badTokenResponse = await fetch(`${apiUrl}/api/health`, {
      headers: { Authorization: "Bearer invalid-token" },
    });
    expect(badTokenResponse.status).toBe(200);
    const badTokenBody = (await badTokenResponse.json()) as { status: string; timestamp: string };
    expect(badTokenBody.status).toBe("ok");
    expect(typeof badTokenBody.timestamp).toBe("string");
  });

  it("allows all handlers on a controller class decorated with @Public()", async () => {
    for (const path of ["/api/public-class/one", "/api/public-class/two"]) {
      const noTokenResponse = await fetch(`${apiUrl}${path}`);
      expect(noTokenResponse.status).toBe(200);

      const badTokenResponse = await fetch(`${apiUrl}${path}`, {
        headers: { Authorization: "Bearer invalid-token" },
      });
      expect(badTokenResponse.status).toBe(200);
    }
  });

  it("bypasses guard for handler-level @Public() while protecting sibling handlers", async () => {
    const openResponse = await fetch(`${apiUrl}/api/mixed/open`);
    expect(openResponse.status).toBe(200);

    const openBadTokenResponse = await fetch(`${apiUrl}/api/mixed/open`, {
      headers: { Authorization: "Bearer invalid-token" },
    });
    expect(openBadTokenResponse.status).toBe(200);

    const lockedResponse = await fetch(`${apiUrl}/api/mixed/locked`);
    expectNonLeaky401(lockedResponse.status, await lockedResponse.text());

    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: "user-mixed",
    });
    const lockedAuthResponse = await fetch(`${apiUrl}/api/mixed/locked`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(lockedAuthResponse.status).toBe(200);
    expect(await lockedAuthResponse.json()).toEqual({ user: { sub: "user-mixed" } });
  });
});

describe("@Public() metadata and production module wiring", () => {
  it("exports IS_PUBLIC_KEY and marks both classes and handlers with true", () => {
    expect(IS_PUBLIC_KEY).toBe("isPublic");
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, PublicClassController)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MixedController.prototype.getOpen)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MixedController.prototype.getLocked)).toBeUndefined();
  });

  it("decorates HealthController with @Public() and imports AuthModule in AppModule", async () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, HealthController)).toBe(true);

    const previousDatabaseUrl = process.env.DATABASE_URL;
    const previousSupabaseUrl = process.env.SUPABASE_URL;
    process.env.DATABASE_URL = DATABASE_URL;
    process.env.SUPABASE_URL = "https://example.supabase.co";

    try {
      const { AppModule } = await import("../src/app.module");
      const imports = (Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule) ?? []) as unknown[];
      await Promise.allSettled(imports);

      expect(imports).toContain(AuthModule);
    } finally {
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }
      if (previousSupabaseUrl === undefined) {
        delete process.env.SUPABASE_URL;
      } else {
        process.env.SUPABASE_URL = previousSupabaseUrl;
      }
    }
  });
});
