import "dotenv/config";
import "reflect-metadata";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  type INestApplication,
  Module,
  Post,
} from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { PrismaPg } from "@prisma/adapter-pg";
import { SignJWT, exportJWK, generateKeyPair, type JWK, type KeyLike } from "jose";
import { AuthModule } from "../../src/auth/auth.module";
import type { AuthenticatedUser } from "../../src/auth/auth.types";
import { AuthUserService } from "../../src/auth/auth-user.service";
import { CurrentUser } from "../../src/auth/current-user.decorator";
import { Public } from "../../src/auth/public.decorator";
import { Roles } from "../../src/auth/roles.decorator";
import { validateEnv } from "../../src/config/env.validation";
import { PrismaClient } from "../../src/generated/prisma/client";
import { UserRole } from "../../src/generated/prisma/enums";
import { HealthModule } from "../../src/health/health.module";
import { PrismaModule } from "../../src/prisma/prisma.module";
import { PrismaService } from "../../src/prisma/prisma.service";

const connectionString = process.env.DATABASE_URL_TEST;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL_TEST must be defined to run integration tests (see apps/api/.env.example).",
  );
}

const ES256_KID = "integration-es256-key";

const NEW_USER_ID = "aaaa1111-1111-4111-8111-111111111111";
const ADMIN_USER_ID = "aaaa2222-2222-4222-8222-222222222222";
const RACE_USER_ID = "aaaa3333-3333-4333-8333-333333333333";
const INVALID_USER_ID = "aaaa4444-4444-4444-8444-444444444444";
const COLLISION_OWNER_ID = "aaaa5555-5555-4555-8555-555555555555";
const COLLISION_CALLER_ID = "aaaa6666-6666-4666-8666-666666666666";
const UPPERCASE_USER_ID = "AAAA7777-7777-4777-8777-BBBBBBBBBBBB";
const UPPERCASE_USER_ID_LOWER = UPPERCASE_USER_ID.toLowerCase();

const TEST_USER_IDS = [
  NEW_USER_ID,
  ADMIN_USER_ID,
  RACE_USER_ID,
  INVALID_USER_ID,
  COLLISION_OWNER_ID,
  COLLISION_CALLER_ID,
  UPPERCASE_USER_ID_LOWER,
];

const TEST_USER_EMAILS = [
  "kan104-new@example.com",
  "kan104-admin@example.com",
  "kan104-admin-updated@example.com",
  "kan104-race@example.com",
  "kan104-invalid@example.com",
  "kan104-collision@example.com",
  "kan104-caller@example.com",
  "KAN104-Upper@Example.COM",
];

@Controller("protected")
class IntegrationProtectedController {
  @Get("me")
  getMe(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentUser("id") id: string,
    @CurrentUser("email") email: string,
    @CurrentUser("role") role: UserRole,
  ): { user: AuthenticatedUser; id: string; email: string; role: UserRole } {
    return { user, id, email, role };
  }
}

@Roles(UserRole.ADMIN)
@Controller("admin/dashboard")
class IntegrationAdminClassController {
  @Get("stats")
  getStats(@CurrentUser() user: AuthenticatedUser): { ok: boolean; user: AuthenticatedUser } {
    return { ok: true, user };
  }

  @Post("settings")
  @HttpCode(200)
  updateSettings(
    @Body() body: Record<string, unknown>,
    @CurrentUser("role") role: UserRole,
  ): { ok: boolean; role: UserRole; received: Record<string, unknown> } {
    return { ok: true, role, received: body };
  }

  @Roles(UserRole.USER)
  @Get("user-allowed")
  getUserAllowed(@CurrentUser("role") role: UserRole): { ok: boolean; role: UserRole } {
    return { ok: true, role };
  }
}

@Controller("admin/actions")
class IntegrationAdminMethodController {
  @Roles(UserRole.ADMIN)
  @Post("promote")
  @HttpCode(200)
  promote(@CurrentUser("role") role: UserRole): { ok: boolean; role: UserRole } {
    return { ok: true, role };
  }

  @Get("info")
  getInfo(@CurrentUser("role") role: UserRole): { ok: boolean; role: UserRole } {
    return { ok: true, role };
  }
}

@Controller("public-test")
class IntegrationPublicController {
  @Public()
  @Get("open")
  getOpen(@CurrentUser() user: AuthenticatedUser | undefined): {
    ok: boolean;
    hasUser: boolean;
  } {
    return { ok: true, hasUser: user !== undefined };
  }

  @Public()
  @Roles(UserRole.ADMIN)
  @Get("misconfigured")
  getMisconfigured(): { ok: boolean } {
    return { ok: true };
  }
}

interface RowMetadata {
  xmin: string;
  ctid: string;
  email: string;
  role: string;
}

describe("auth provisioning, @CurrentUser, and RolesGuard integration", () => {
  let prisma: PrismaClient;
  let jwksServer: Server;
  let jwksBaseUrl: string;
  let issuer: string;
  let privateKey: KeyLike;
  let app: INestApplication;
  let apiUrl: string;

  async function cleanupTestUsers(): Promise<void> {
    await prisma.user.deleteMany({
      where: {
        OR: [{ id: { in: TEST_USER_IDS } }, { email: { in: TEST_USER_EMAILS } }],
      },
    });
  }

  async function signJwt(options: {
    sub?: string;
    email?: string;
    role?: string;
  }): Promise<string> {
    const claims: Record<string, unknown> = {};
    if (options.email !== undefined) {
      claims.email = options.email;
    }
    if (options.role !== undefined) {
      claims.role = options.role;
    }

    const jwt = new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid: ES256_KID })
      .setIssuer(issuer)
      .setAudience("authenticated")
      .setIssuedAt()
      .setExpirationTime("5m");

    if (options.sub !== undefined) {
      jwt.setSubject(options.sub);
    }

    return jwt.sign(privateKey);
  }

  async function getRowMetadata(id: string): Promise<RowMetadata | null> {
    const rows = await prisma.$queryRaw<RowMetadata[]>`
      SELECT xmin::text AS xmin, ctid::text AS ctid, email, role::text AS role
      FROM users
      WHERE id = ${id}::uuid
    `;
    return rows[0] ?? null;
  }

  beforeAll(async () => {
    const adapter = new PrismaPg({ connectionString });
    prisma = new PrismaClient({ adapter });
    await prisma.$connect();

    const pair = await generateKeyPair("ES256");
    privateKey = pair.privateKey;
    const jwk: JWK = {
      ...(await exportJWK(pair.publicKey)),
      kid: ES256_KID,
      use: "sig",
      alg: "ES256",
    };
    const jwksBody = JSON.stringify({ keys: [jwk] });

    jwksServer = createServer((req, res) => {
      if (req.method === "GET" && req.url === "/auth/v1/.well-known/jwks.json") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(jwksBody);
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      jwksServer.listen(0, "127.0.0.1", () => resolve());
    });
    jwksBaseUrl = `http://127.0.0.1:${(jwksServer.address() as AddressInfo).port}`;
    issuer = `${jwksBaseUrl}/auth/v1`;

    @Module({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          skipProcessEnv: true,
          validate: () =>
            validateEnv({
              DATABASE_URL: connectionString,
              SUPABASE_URL: jwksBaseUrl,
            }),
        }),
        PrismaModule,
        AuthModule,
        HealthModule,
      ],
      controllers: [
        IntegrationProtectedController,
        IntegrationAdminClassController,
        IntegrationAdminMethodController,
        IntegrationPublicController,
      ],
    })
    class IntegrationTestModule {}

    app = await NestFactory.create(IntegrationTestModule, { logger: false });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    apiUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  beforeEach(async () => {
    await cleanupTestUsers();
  });

  afterAll(async () => {
    await cleanupTestUsers();
    await app?.close();
    if (jwksServer) {
      await new Promise<void>((resolve, reject) => {
        jwksServer.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await prisma?.$disconnect();
  });

  it("provisions a new user with role USER on first authenticated request and injects @CurrentUser selectors", async () => {
    const token = await signJwt({
      sub: NEW_USER_ID,
      email: "kan104-new@example.com",
      role: "authenticated",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: { id: NEW_USER_ID, email: "kan104-new@example.com", role: UserRole.USER },
      id: NEW_USER_ID,
      email: "kan104-new@example.com",
      role: UserRole.USER,
    });

    const row = await prisma.user.findUnique({
      where: { id: NEW_USER_ID },
      select: { id: true, email: true, role: true },
    });
    expect(row).toEqual({
      id: NEW_USER_ID,
      email: "kan104-new@example.com",
      role: UserRole.USER,
    });
  });

  it("normalizes uppercase UUID sub to lowercase and trims email preserving case on provisioning", async () => {
    const token = await signJwt({
      sub: UPPERCASE_USER_ID,
      email: "  KAN104-Upper@Example.COM  ",
      role: "ADMIN",
    });

    const response = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        id: UPPERCASE_USER_ID_LOWER,
        email: "KAN104-Upper@Example.COM",
        role: UserRole.USER,
      },
      id: UPPERCASE_USER_ID_LOWER,
      email: "KAN104-Upper@Example.COM",
      role: UserRole.USER,
    });
  });

  it("preserves DB role ADMIN even when JWT claims role authenticated or USER", async () => {
    await prisma.user.create({
      data: {
        id: ADMIN_USER_ID,
        email: "kan104-admin@example.com",
        role: UserRole.ADMIN,
      },
    });

    for (const claimedRole of ["authenticated", "USER"]) {
      const token = await signJwt({
        sub: ADMIN_USER_ID,
        email: "kan104-admin@example.com",
        role: claimedRole,
      });

      const response = await fetch(`${apiUrl}/api/protected/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        user: {
          id: ADMIN_USER_ID,
          email: "kan104-admin@example.com",
          role: UserRole.ADMIN,
        },
        id: ADMIN_USER_ID,
        email: "kan104-admin@example.com",
        role: UserRole.ADMIN,
      });
    }

    const row = await prisma.user.findUniqueOrThrow({
      where: { id: ADMIN_USER_ID },
      select: { role: true },
    });
    expect(row.role).toBe(UserRole.ADMIN);
  });

  it("performs no DB UPDATE when email is unchanged (xmin and ctid stay identical) and updates email only when changed", async () => {
    await prisma.user.create({
      data: {
        id: ADMIN_USER_ID,
        email: "kan104-admin@example.com",
        role: UserRole.ADMIN,
      },
    });

    const before = await getRowMetadata(ADMIN_USER_ID);
    expect(before).not.toBeNull();

    const sameEmailToken = await signJwt({
      sub: ADMIN_USER_ID,
      email: "kan104-admin@example.com",
      role: "USER",
    });
    const sameEmailResponse = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${sameEmailToken}` },
    });
    expect(sameEmailResponse.status).toBe(200);

    const afterSameEmail = await getRowMetadata(ADMIN_USER_ID);
    expect(afterSameEmail).toEqual(before);

    const changedEmailToken = await signJwt({
      sub: ADMIN_USER_ID,
      email: "kan104-admin-updated@example.com",
      role: "USER",
    });
    const changedEmailResponse = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${changedEmailToken}` },
    });
    expect(changedEmailResponse.status).toBe(200);
    expect(await changedEmailResponse.json()).toEqual({
      user: {
        id: ADMIN_USER_ID,
        email: "kan104-admin-updated@example.com",
        role: UserRole.ADMIN,
      },
      id: ADMIN_USER_ID,
      email: "kan104-admin-updated@example.com",
      role: UserRole.ADMIN,
    });

    const afterChangedEmail = await getRowMetadata(ADMIN_USER_ID);
    expect(afterChangedEmail?.email).toBe("kan104-admin-updated@example.com");
    expect(afterChangedEmail?.role).toBe(UserRole.ADMIN);
    expect(afterChangedEmail?.xmin).not.toBe(before?.xmin);
  });

  it("rejects valid JWT missing email or with non-UUID sub with 401 without creating a users row", async () => {
    const missingEmailToken = await signJwt({
      sub: INVALID_USER_ID,
      role: "authenticated",
    });
    const nonUuidSubToken = await signJwt({
      sub: "not-a-uuid",
      email: "kan104-invalid@example.com",
      role: "authenticated",
    });

    const missingEmailResp = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${missingEmailToken}` },
    });
    const nonUuidResp = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${nonUuidSubToken}` },
    });

    expect(missingEmailResp.status).toBe(401);
    expect(nonUuidResp.status).toBe(401);

    const count = await prisma.user.count({
      where: {
        OR: [{ id: INVALID_USER_ID }, { email: "kan104-invalid@example.com" }],
      },
    });
    expect(count).toBe(0);
  });

  it("handles two concurrent first authenticated requests for the same new sub safely", async () => {
    const token = await signJwt({
      sub: RACE_USER_ID,
      email: "kan104-race@example.com",
      role: "authenticated",
    });

    const [respOne, respTwo] = await Promise.all([
      fetch(`${apiUrl}/api/protected/me`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`${apiUrl}/api/protected/me`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    expect(respOne.status).toBe(200);
    expect(respTwo.status).toBe(200);

    const expectedUser = {
      id: RACE_USER_ID,
      email: "kan104-race@example.com",
      role: UserRole.USER,
    };
    expect((await respOne.json()).user).toEqual(expectedUser);
    expect((await respTwo.json()).user).toEqual(expectedUser);

    const rows = await prisma.user.findMany({
      where: { id: RACE_USER_ID },
      select: { id: true, email: true, role: true },
    });
    expect(rows).toEqual([expectedUser]);
  });

  it("enforces @Roles(ADMIN) on /api/admin/* returning 403 for DB USER (even with body/JWT spoofing) and 200 for DB ADMIN", async () => {
    const userToken = await signJwt({
      sub: NEW_USER_ID,
      email: "kan104-new@example.com",
      role: "ADMIN",
    });

    const userClassGet = await fetch(`${apiUrl}/api/admin/dashboard/stats`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const userClassPost = await fetch(`${apiUrl}/api/admin/dashboard/settings`, {
      method: "POST",
      headers: { Authorization: `Bearer ${userToken}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "ADMIN" }),
    });
    const userMethodPost = await fetch(`${apiUrl}/api/admin/actions/promote`, {
      method: "POST",
      headers: { Authorization: `Bearer ${userToken}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "ADMIN" }),
    });
    const userAllowedOverride = await fetch(`${apiUrl}/api/admin/dashboard/user-allowed`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const userUndecoratedSibling = await fetch(`${apiUrl}/api/admin/actions/info`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });

    expect(userClassGet.status).toBe(403);
    expect(userClassPost.status).toBe(403);
    expect(userMethodPost.status).toBe(403);
    expect(userAllowedOverride.status).toBe(200);
    expect(userUndecoratedSibling.status).toBe(200);

    await prisma.user.create({
      data: {
        id: ADMIN_USER_ID,
        email: "kan104-admin@example.com",
        role: UserRole.ADMIN,
      },
    });
    const adminToken = await signJwt({
      sub: ADMIN_USER_ID,
      email: "kan104-admin@example.com",
      role: "USER",
    });

    const adminClassGet = await fetch(`${apiUrl}/api/admin/dashboard/stats`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const adminClassPost = await fetch(`${apiUrl}/api/admin/dashboard/settings`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "USER" }),
    });
    const adminMethodPost = await fetch(`${apiUrl}/api/admin/actions/promote`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "USER" }),
    });

    expect(adminClassGet.status).toBe(200);
    expect(adminClassPost.status).toBe(200);
    expect(adminMethodPost.status).toBe(200);
  });

  it("allows @Public() routes without token and without querying users, and fails closed on @Public() + @Roles(ADMIN)", async () => {
    const authUserService = app.get(AuthUserService);
    const prismaService = app.get(PrismaService);
    const syncUserFromClaimsSpy = jest.spyOn(authUserService, "syncUserFromClaims");
    const findUniqueSpy = jest.spyOn(prismaService.user, "findUnique");
    const createSpy = jest.spyOn(prismaService.user, "create");
    const updateSpy = jest.spyOn(prismaService.user, "update");

    try {
      const publicResp = await fetch(`${apiUrl}/api/public-test/open`);
      expect(publicResp.status).toBe(200);
      expect(await publicResp.json()).toEqual({ ok: true, hasUser: false });

      const healthResp = await fetch(`${apiUrl}/api/health`);
      expect(healthResp.status).toBe(200);

      const misconfiguredResp = await fetch(`${apiUrl}/api/public-test/misconfigured`);
      expect(misconfiguredResp.status).toBe(403);
      const misconfiguredBody = (await misconfiguredResp.json()) as {
        statusCode: number;
        message: string;
      };
      expect(misconfiguredBody.statusCode).toBe(403);
      expect(misconfiguredBody.message).toBe("Insufficient permissions");

      expect(syncUserFromClaimsSpy).not.toHaveBeenCalled();
      expect(findUniqueSpy).not.toHaveBeenCalled();
      expect(createSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      syncUserFromClaimsSpy.mockRestore();
      findUniqueSpy.mockRestore();
      createSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("returns non-leaky 409 Conflict when JWT email collides with a different existing users.id", async () => {
    await prisma.user.create({
      data: {
        id: COLLISION_OWNER_ID,
        email: "kan104-collision@example.com",
        role: UserRole.ADMIN,
      },
    });

    // Collision on first-request INSERT
    const createCollisionToken = await signJwt({
      sub: COLLISION_CALLER_ID,
      email: "kan104-collision@example.com",
    });
    const createCollisionResp = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${createCollisionToken}` },
    });
    const createCollisionText = await createCollisionResp.text();
    expect(createCollisionResp.status).toBe(409);
    expect(JSON.parse(createCollisionText)).toMatchObject({
      statusCode: 409,
      message: "User account conflicts with an existing record",
    });
    expect(createCollisionText).not.toContain(COLLISION_OWNER_ID);
    expect(createCollisionText).not.toContain(COLLISION_CALLER_ID);
    expect(createCollisionText).not.toContain("kan104-collision@example.com");
    expect(createCollisionText).not.toContain("P2002");

    // Collision on existing-user email UPDATE
    await prisma.user.create({
      data: {
        id: COLLISION_CALLER_ID,
        email: "kan104-caller@example.com",
        role: UserRole.USER,
      },
    });
    const updateCollisionResp = await fetch(`${apiUrl}/api/protected/me`, {
      headers: { Authorization: `Bearer ${createCollisionToken}` },
    });
    const updateCollisionText = await updateCollisionResp.text();
    expect(updateCollisionResp.status).toBe(409);
    expect(JSON.parse(updateCollisionText)).toMatchObject({
      statusCode: 409,
      message: "User account conflicts with an existing record",
    });
    expect(updateCollisionText).not.toContain(COLLISION_OWNER_ID);
    expect(updateCollisionText).not.toContain(COLLISION_CALLER_ID);
    expect(updateCollisionText).not.toContain("kan104-collision@example.com");
    expect(updateCollisionText).not.toContain("P2002");

    // Original owner row and caller row remain untouched
    const owner = await prisma.user.findUniqueOrThrow({
      where: { id: COLLISION_OWNER_ID },
      select: { id: true, email: true, role: true },
    });
    const caller = await prisma.user.findUniqueOrThrow({
      where: { id: COLLISION_CALLER_ID },
      select: { id: true, email: true, role: true },
    });
    expect(owner).toEqual({
      id: COLLISION_OWNER_ID,
      email: "kan104-collision@example.com",
      role: UserRole.ADMIN,
    });
    expect(caller).toEqual({
      id: COLLISION_CALLER_ID,
      email: "kan104-caller@example.com",
      role: UserRole.USER,
    });
  });
});
