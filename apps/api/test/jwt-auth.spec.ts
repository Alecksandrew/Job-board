import "reflect-metadata";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  ConflictException,
  Controller,
  Get,
  type INestApplication,
  Module,
  Req,
} from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD, NestFactory, Reflector } from "@nestjs/core";
import { SignJWT, exportJWK, generateKeyPair, type JWK, type KeyLike } from "jose";
import { AuthModule } from "../src/auth/auth.module";
import type { AuthenticatedRequest, AuthenticatedUser } from "../src/auth/auth.types";
import { AuthUserService } from "../src/auth/auth-user.service";
import { JwtAuthGuard } from "../src/auth/jwt-auth.guard";
import { IS_PUBLIC_KEY, Public } from "../src/auth/public.decorator";
import { RolesGuard } from "../src/auth/roles.guard";
import { validateEnv, type Env } from "../src/config/env.validation";
import { UserRole } from "../src/generated/prisma/enums";
import { HealthController } from "../src/health/health.controller";
import { HealthModule } from "../src/health/health.module";
import { PrismaModule } from "../src/prisma/prisma.module";
import { PrismaService } from "../src/prisma/prisma.service";

const ES256_KID = "es256-test-key";
const RS256_KID = "rs256-test-key";
const DEFAULT_AUDIENCE = "authenticated";
const CUSTOM_AUDIENCE = "custom-api-aud";
const DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/job_board";

const USER_ES256_ID = "10000000-0000-4000-8000-000000000001";
const USER_RS256_ID = "10000000-0000-4000-8000-000000000002";
const USER_CASE_ID = "10000000-0000-4000-8000-000000000003";
const USER_NORMALIZE_ID = "10000000-AAAA-4000-8000-BBBBBBBBBBBB";
const USER_NORMALIZE_ID_LOWER = USER_NORMALIZE_ID.toLowerCase();
const USER_TRAILING_SLASH_ID = "10000000-0000-4000-8000-000000000005";
const USER_CUSTOM_AUD_ID = "10000000-0000-4000-8000-000000000006";
const USER_MIXED_ID = "10000000-0000-4000-8000-000000000007";
const USER_CONFLICT_ID = "10000000-0000-4000-8000-000000000008";
const USER_ERROR_ID = "10000000-0000-4000-8000-000000000009";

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

interface MockUserDelegate {
  findUnique: jest.Mock<Promise<AuthenticatedUser | null>, [unknown]>;
  create: jest.Mock<Promise<AuthenticatedUser>, [unknown]>;
  update: jest.Mock<Promise<AuthenticatedUser>, [unknown]>;
}

function createInMemoryUserMock(): {
  users: Map<string, AuthenticatedUser>;
  delegate: MockUserDelegate;
  reset: () => void;
} {
  const users = new Map<string, AuthenticatedUser>();

  const findUnique = jest.fn<Promise<AuthenticatedUser | null>, [unknown]>();
  const create = jest.fn<Promise<AuthenticatedUser>, [unknown]>();
  const update = jest.fn<Promise<AuthenticatedUser>, [unknown]>();

  const reset = (): void => {
    users.clear();
    findUnique.mockReset();
    create.mockReset();
    update.mockReset();

    findUnique.mockImplementation(async (args: unknown) => {
      const { where } = args as { where: { id: string } };
      const existing = users.get(where.id);
      return existing ? { ...existing } : null;
    });

    create.mockImplementation(async (args: unknown) => {
      const { data } = args as { data: AuthenticatedUser };
      const row: AuthenticatedUser = {
        id: data.id,
        email: data.email,
        role: data.role,
      };
      users.set(row.id, row);
      return { ...row };
    });

    update.mockImplementation(async (args: unknown) => {
      const { where, data } = args as {
        where: { id: string };
        data: Partial<AuthenticatedUser>;
      };
      const existing = users.get(where.id);
      if (!existing) {
        throw new Error("Mock record not found");
      }
      const next: AuthenticatedUser = {
        id: existing.id,
        email: data.email ?? existing.email,
        role: data.role ?? existing.role,
      };
      users.set(next.id, next);
      return { ...next };
    });
  };

  reset();

  return {
    users,
    delegate: { findUnique, create, update },
    reset,
  };
}

function expectNoUserQueries(delegate: MockUserDelegate): void {
  expect(delegate.findUnique).not.toHaveBeenCalled();
  expect(delegate.create).not.toHaveBeenCalled();
  expect(delegate.update).not.toHaveBeenCalled();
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

async function createTestApp(
  rawEnv: Record<string, string | undefined>,
  mockUserDelegate: MockUserDelegate,
): Promise<{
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
  const prismaService = app.get(PrismaService);
  Object.defineProperty(prismaService, "user", {
    value: mockUserDelegate,
    configurable: true,
    writable: true,
  });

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

  const mockPrisma = createInMemoryUserMock();

  let onModuleInitSpy: jest.SpyInstance;
  let onModuleDestroySpy: jest.SpyInstance;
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
    onModuleInitSpy = jest.spyOn(PrismaService.prototype, "onModuleInit").mockResolvedValue();
    onModuleDestroySpy = jest.spyOn(PrismaService.prototype, "onModuleDestroy").mockResolvedValue();

    jwks = await startJwksServer();
    unreachableBaseUrl = await getClosedLocalUrl();

    const mainInstance = await createTestApp(
      {
        DATABASE_URL,
        SUPABASE_URL: jwks.baseUrl,
      },
      mockPrisma.delegate,
    );
    app = mainInstance.app;
    apiUrl = mainInstance.baseUrl;

    const trailingSlashInstance = await createTestApp(
      {
        DATABASE_URL,
        SUPABASE_URL: `${jwks.baseUrl}///`,
      },
      mockPrisma.delegate,
    );
    trailingSlashApp = trailingSlashInstance.app;
    trailingSlashApiUrl = trailingSlashInstance.baseUrl;

    const customAudienceInstance = await createTestApp(
      {
        DATABASE_URL,
        SUPABASE_URL: jwks.baseUrl,
        SUPABASE_JWT_AUDIENCE: CUSTOM_AUDIENCE,
      },
      mockPrisma.delegate,
    );
    customAudienceApp = customAudienceInstance.app;
    customAudienceApiUrl = customAudienceInstance.baseUrl;

    const unreachableInstance = await createTestApp(
      {
        DATABASE_URL,
        SUPABASE_URL: unreachableBaseUrl,
      },
      mockPrisma.delegate,
    );
    unreachableJwksApp = unreachableInstance.app;
    unreachableJwksApiUrl = unreachableInstance.baseUrl;
  });

  beforeEach(() => {
    mockPrisma.reset();
  });

  afterAll(async () => {
    await Promise.all([
      app?.close(),
      trailingSlashApp?.close(),
      customAudienceApp?.close(),
      unreachableJwksApp?.close(),
    ]);
    onModuleInitSpy?.mockRestore();
    onModuleDestroySpy?.mockRestore();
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

  it("rejects protected routes with 401 when Authorization header is missing without querying DB", async () => {
    const response = await fetch(`${apiUrl}/api/protected/me`);
    const bodyText = await response.text();

    expectNonLeaky401(response.status, bodyText);
    expectNoUserQueries(mockPrisma.delegate);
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
  ])(
    "rejects malformed Authorization header ($label) with 401 without querying DB",
    async ({ buildHeader }) => {
      const token = await signJwt({
        privateKey: jwks.es256PrivateKey,
        alg: "ES256",
        kid: ES256_KID,
        issuer: jwks.issuer,
        sub: USER_ES256_ID,
        claims: { email: "es256@example.com" },
      });

      const response = await fetch(`${apiUrl}/api/protected/me`, {
        headers: { Authorization: buildHeader(token) },
      });
      const bodyText = await response.text();

      expectNonLeaky401(response.status, bodyText, [token]);
      expectNoUserQueries(mockPrisma.delegate);
    },
  );

  it("rejects JWT signed by an untrusted key with 401 without querying DB", async () => {
    const token = await signJwt({
      privateKey: jwks.untrustedPrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("rejects JWT with mismatched issuer with 401 without querying DB", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: "https://wrong-issuer.example.com/auth/v1",
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("rejects JWT with mismatched audience with 401 without querying DB", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      audience: "wrong-audience",
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("rejects expired JWT with 401 without querying DB", async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com" },
      issuedAt: nowSeconds - 600,
      expiresAt: nowSeconds - 60,
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it.each([
    { label: "missing sub", sub: undefined },
    { label: "empty sub", sub: "" },
    { label: "whitespace-only sub", sub: "   " },
    { label: "non-UUID sub", sub: "user-123" },
    { label: "non-RFC-4122 UUID sub", sub: "00000000-0000-0000-0000-000000000001" },
  ])("rejects JWT with $label with 401 without querying DB", async ({ sub }) => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub,
      claims: { email: "user@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const secretFragments = sub && sub.trim().length > 0 ? [token, sub] : [token];
    expectNonLeaky401(response.status, await response.text(), secretFragments);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it.each([
    { label: "missing email", claims: {} },
    { label: "empty email", claims: { email: "" } },
    { label: "whitespace-only email", claims: { email: "   \t  " } },
    { label: "non-string email (number)", claims: { email: 42 } },
    { label: "non-string email (null)", claims: { email: null } },
    { label: "non-string email (object)", claims: { email: { address: "a@example.com" } } },
  ])("rejects JWT with $label with non-leaky 401 without querying DB", async ({ claims }) => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_ES256_ID,
      claims,
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token, USER_ES256_ID]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("rejects symmetric HS256 JWT with 401 without querying DB", async () => {
    const secret = new TextEncoder().encode("symmetric-secret-that-must-never-verify-123456");
    const token = await signJwt({
      privateKey: secret,
      alg: "HS256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("rejects malformed non-JWT string with 401 without querying DB", async () => {
    const malformed = "not-a-valid-jwt-token";
    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${malformed}` },
    });
    expectNonLeaky401(response.status, await response.text(), [malformed]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("rejects JWT with unknown kid with 401 without querying DB", async () => {
    const token = await signJwt({
      privateKey: jwks.untrustedPrivateKey,
      alg: "ES256",
      kid: "unknown-kid",
      issuer: jwks.issuer,
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("rejects request with 401 without leaking errors or querying DB when JWKS endpoint is unreachable", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: `${unreachableBaseUrl}/auth/v1`,
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com" },
    });

    const response = await fetch(`${unreachableJwksApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expectNonLeaky401(response.status, await response.text(), [token, unreachableBaseUrl]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("allows valid ES256 JWT, provisions USER in DB, and ignores JWT role claim", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_ES256_ID,
      claims: { email: "es256@example.com", role: "authenticated" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        id: USER_ES256_ID,
        email: "es256@example.com",
        role: UserRole.USER,
      },
    });
    expect(mockPrisma.delegate.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.delegate.update).not.toHaveBeenCalled();
  });

  it("allows valid RS256 JWT and returns DB-backed role instead of JWT role claim", async () => {
    mockPrisma.users.set(USER_RS256_ID, {
      id: USER_RS256_ID,
      email: "rs256@example.com",
      role: UserRole.ADMIN,
    });

    const token = await signJwt({
      privateKey: jwks.rs256PrivateKey,
      alg: "RS256",
      kid: RS256_KID,
      issuer: jwks.issuer,
      sub: USER_RS256_ID,
      claims: { email: "rs256@example.com", role: "USER" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        id: USER_RS256_ID,
        email: "rs256@example.com",
        role: UserRole.ADMIN,
      },
    });
    expect(mockPrisma.delegate.create).not.toHaveBeenCalled();
    expect(mockPrisma.delegate.update).not.toHaveBeenCalled();
  });

  it("normalizes uppercase UUID sub to lowercase, trims email preserving case, and attaches only id/email/role", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: `  ${USER_NORMALIZE_ID}  `,
      claims: { email: "  MixedCase.User@Example.COM  ", role: "ADMIN" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: Record<string, unknown> };
    expect(body.user).toEqual({
      id: USER_NORMALIZE_ID_LOWER,
      email: "MixedCase.User@Example.COM",
      role: UserRole.USER,
    });
    expect(Object.keys(body.user).sort()).toEqual(["email", "id", "role"]);

    // Direct guard invocation verifies exact request.user keys and AuthUserService arg passing
    const configService = {
      get: (key: keyof Env) => (key === "SUPABASE_URL" ? jwks.baseUrl : DEFAULT_AUDIENCE),
    } as unknown as ConfigService<Env, true>;
    const provisionOrLoadUser = jest.fn().mockResolvedValue({
      id: USER_NORMALIZE_ID_LOWER,
      email: "MixedCase.User@Example.COM",
      role: UserRole.USER,
    });
    const authUserService = { provisionOrLoadUser } as unknown as AuthUserService;
    const guard = new JwtAuthGuard(new Reflector(), configService, authUserService);
    const req: { headers: Record<string, string>; user?: Record<string, unknown> } = {
      headers: { authorization: `Bearer ${token}` },
    };
    const context = {
      getHandler: () => ProtectedController.prototype.getMe,
      getClass: () => ProtectedController,
      switchToHttp: () => ({ getRequest: () => req }),
    };

    const allowed = await guard.canActivate(context as never);
    expect(allowed).toBe(true);
    expect(provisionOrLoadUser).toHaveBeenCalledWith({
      id: USER_NORMALIZE_ID_LOWER,
      email: "MixedCase.User@Example.COM",
    });
    expect(Object.keys(req.user ?? {}).sort()).toEqual(["email", "id", "role"]);
  });

  it("propagates ConflictException as HTTP 409 instead of masking it as 401", async () => {
    mockPrisma.delegate.create.mockRejectedValueOnce({ code: "P2002" });
    mockPrisma.delegate.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_CONFLICT_ID,
      claims: { email: "collision@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const bodyText = await response.text();
    expect(response.status).toBe(409);
    const parsed = JSON.parse(bodyText) as { statusCode?: unknown; message?: unknown };
    expect(parsed.statusCode).toBe(409);
    expect(parsed.message).toBe("User account conflicts with an existing record");
    expect(bodyText).not.toContain(USER_CONFLICT_ID);
    expect(bodyText).not.toContain("collision@example.com");
    expect(bodyText).not.toContain("P2002");

    // Also verify direct guard rethrows ConflictException untouched
    const configService = {
      get: (key: keyof Env) => (key === "SUPABASE_URL" ? jwks.baseUrl : DEFAULT_AUDIENCE),
    } as unknown as ConfigService<Env, true>;
    const conflictError = new ConflictException("User account conflicts with an existing record");
    const authUserService = {
      provisionOrLoadUser: jest.fn().mockRejectedValue(conflictError),
    } as unknown as AuthUserService;
    const guard = new JwtAuthGuard(new Reflector(), configService, authUserService);
    const context = {
      getHandler: () => ProtectedController.prototype.getMe,
      getClass: () => ProtectedController,
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization: `Bearer ${token}` } }),
      }),
    };
    await expect(guard.canActivate(context as never)).rejects.toBe(conflictError);
  });

  it("propagates unexpected DB errors as HTTP 500 instead of masking them as 401", async () => {
    mockPrisma.delegate.findUnique.mockRejectedValueOnce(new Error("database unavailable"));

    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_ERROR_ID,
      claims: { email: "db-error@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(500);
  });

  it.each(["bearer", "BeArEr"])("accepts case-insensitive Bearer scheme (%s)", async (scheme) => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_CASE_ID,
      claims: { email: "case@example.com" },
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `${scheme} ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        id: USER_CASE_ID,
        email: "case@example.com",
        role: UserRole.USER,
      },
    });
  });

  it("works when SUPABASE_URL has trailing slashes", async () => {
    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_TRAILING_SLASH_ID,
      claims: { email: "trailing@example.com" },
    });

    const response = await fetch(`${trailingSlashApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        id: USER_TRAILING_SLASH_ID,
        email: "trailing@example.com",
        role: UserRole.USER,
      },
    });
  });

  it("enforces custom SUPABASE_JWT_AUDIENCE", async () => {
    const validCustomToken = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      audience: CUSTOM_AUDIENCE,
      sub: USER_CUSTOM_AUD_ID,
      claims: { email: "custom-aud@example.com" },
    });
    const defaultAudToken = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      audience: DEFAULT_AUDIENCE,
      sub: USER_CUSTOM_AUD_ID,
      claims: { email: "custom-aud@example.com" },
    });

    const okResponse = await fetch(`${customAudienceApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${validCustomToken}` },
    });
    expect(okResponse.status).toBe(200);
    expect(await okResponse.json()).toEqual({
      user: {
        id: USER_CUSTOM_AUD_ID,
        email: "custom-aud@example.com",
        role: UserRole.USER,
      },
    });

    mockPrisma.delegate.findUnique.mockClear();
    mockPrisma.delegate.create.mockClear();
    mockPrisma.delegate.update.mockClear();

    const rejectedResponse = await fetch(`${customAudienceApiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${defaultAudToken}` },
    });
    expectNonLeaky401(rejectedResponse.status, await rejectedResponse.text(), [defaultAudToken]);
    expectNoUserQueries(mockPrisma.delegate);
  });

  it("allows GET /api/health with no token and with an invalid token without querying DB", async () => {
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

    expectNoUserQueries(mockPrisma.delegate);
  });

  it("allows all handlers on a controller class decorated with @Public() without querying DB", async () => {
    for (const path of ["/api/public-class/one", "/api/public-class/two"]) {
      const noTokenResponse = await fetch(`${apiUrl}${path}`);
      expect(noTokenResponse.status).toBe(200);

      const badTokenResponse = await fetch(`${apiUrl}${path}`, {
        headers: { Authorization: "Bearer invalid-token" },
      });
      expect(badTokenResponse.status).toBe(200);
    }

    expectNoUserQueries(mockPrisma.delegate);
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
    expectNoUserQueries(mockPrisma.delegate);

    const token = await signJwt({
      privateKey: jwks.es256PrivateKey,
      alg: "ES256",
      kid: ES256_KID,
      issuer: jwks.issuer,
      sub: USER_MIXED_ID,
      claims: { email: "mixed@example.com" },
    });
    const lockedAuthResponse = await fetch(`${apiUrl}/api/mixed/locked`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(lockedAuthResponse.status).toBe(200);
    expect(await lockedAuthResponse.json()).toEqual({
      user: {
        id: USER_MIXED_ID,
        email: "mixed@example.com",
        role: UserRole.USER,
      },
    });
  });
});

describe("@Public() metadata and production module wiring", () => {
  it("exports IS_PUBLIC_KEY and marks both classes and handlers with true", () => {
    expect(IS_PUBLIC_KEY).toBe("isPublic");
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, PublicClassController)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MixedController.prototype.getOpen)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MixedController.prototype.getLocked)).toBeUndefined();
  });

  it("wires AuthModule with PrismaModule, AuthUserService, JwtAuthGuard before RolesGuard as APP_GUARD", () => {
    const imports = (Reflect.getMetadata(MODULE_METADATA.IMPORTS, AuthModule) ?? []) as unknown[];
    const providers = (Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AuthModule) ?? []) as Array<{
      provide?: unknown;
      useClass?: unknown;
    }>;
    const exportsList = (Reflect.getMetadata(MODULE_METADATA.EXPORTS, AuthModule) ??
      []) as unknown[];

    expect(imports).toContain(PrismaModule);
    expect(providers).toContain(AuthUserService);
    expect(exportsList).toContain(AuthUserService);

    const guardClasses = providers
      .filter((provider) => typeof provider === "object" && provider?.provide === APP_GUARD)
      .map((provider) => provider.useClass);

    expect(guardClasses).toEqual([JwtAuthGuard, RolesGuard]);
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
