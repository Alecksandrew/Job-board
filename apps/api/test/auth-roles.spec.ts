import "reflect-metadata";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  type INestApplication,
  Module,
  Post,
} from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NestFactory, Reflector } from "@nestjs/core";
import { SignJWT, exportJWK, generateKeyPair, type JWK, type KeyLike } from "jose";
import { AuthModule } from "../src/auth/auth.module";
import type { AuthenticatedUser } from "../src/auth/auth.types";
import { AuthUserService } from "../src/auth/auth-user.service";
import { CurrentUser } from "../src/auth/current-user.decorator";
import { Public } from "../src/auth/public.decorator";
import { ROLES_KEY, Roles } from "../src/auth/roles.decorator";
import { RolesGuard } from "../src/auth/roles.guard";
import { validateEnv } from "../src/config/env.validation";
import { UserRole } from "../src/generated/prisma/enums";
import { PrismaService } from "../src/prisma/prisma.service";

const ES256_KID = "auth-roles-es256-key";
const DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/job_board";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const ADMIN_ID = "20000000-0000-4000-8000-000000000002";
const OTHER_USER_ID = "20000000-0000-4000-8000-000000000003";

@Controller("profile")
class ProfileController {
  @Get("me")
  getMe(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @CurrentUser("id") id: string | undefined,
    @CurrentUser("email") email: string | undefined,
    @CurrentUser("role") role: UserRole | undefined,
  ): {
    hasUser: boolean;
    user: AuthenticatedUser | null;
    id: string | null;
    email: string | null;
    role: UserRole | null;
  } {
    return {
      hasUser: user !== undefined,
      user: user ?? null,
      id: id ?? null,
      email: email ?? null,
      role: role ?? null,
    };
  }

  @Public()
  @Get("public-me")
  getPublicMe(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @CurrentUser("id") id: string | undefined,
    @CurrentUser("email") email: string | undefined,
    @CurrentUser("role") role: UserRole | undefined,
  ): {
    hasUser: boolean;
    user: AuthenticatedUser | null;
    id: string | null;
    email: string | null;
    role: UserRole | null;
  } {
    return {
      hasUser: user !== undefined,
      user: user ?? null,
      id: id ?? null,
      email: email ?? null,
      role: role ?? null,
    };
  }
}

@Roles(UserRole.ADMIN)
@Controller("admin/class")
class AdminClassController {
  @Get("summary")
  getSummary(@CurrentUser() user: AuthenticatedUser): { ok: boolean; user: AuthenticatedUser } {
    return { ok: true, user };
  }

  @Post("action")
  @HttpCode(200)
  postAction(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: AuthenticatedUser,
  ): { ok: boolean; role: UserRole; bodyReceived: Record<string, unknown> } {
    return { ok: true, role: user.role, bodyReceived: body };
  }

  @Roles(UserRole.USER)
  @Get("user-override")
  getUserOverride(@CurrentUser() user: AuthenticatedUser): { ok: boolean; role: UserRole } {
    return { ok: true, role: user.role };
  }
}

@Controller("admin/method")
class AdminMethodController {
  @Roles(UserRole.ADMIN)
  @Get("only-admin")
  getOnlyAdmin(@CurrentUser("role") role: UserRole): { ok: boolean; role: UserRole } {
    return { ok: true, role };
  }

  @Roles(UserRole.ADMIN)
  @Post("mutate")
  @HttpCode(200)
  postMutate(@CurrentUser("role") role: UserRole): { ok: boolean; role: UserRole } {
    return { ok: true, role };
  }

  @Get("no-roles-required")
  getNoRoles(@CurrentUser("role") role: UserRole): { ok: boolean; role: UserRole } {
    return { ok: true, role };
  }

  @Roles()
  @Get("empty-roles")
  getEmptyRoles(): { ok: boolean } {
    return { ok: true };
  }
}

@Controller("misconfigured")
class MisconfiguredController {
  @Public()
  @Roles(UserRole.ADMIN)
  @Get("public-admin")
  getPublicAdmin(): { ok: boolean } {
    return { ok: true };
  }
}

interface MockUserDelegate {
  findUnique: jest.Mock<Promise<AuthenticatedUser | null>, [unknown]>;
  create: jest.Mock<Promise<AuthenticatedUser>, [unknown]>;
  update: jest.Mock<Promise<AuthenticatedUser>, [unknown]>;
}

function createMockPrismaUser(): MockUserDelegate {
  return {
    findUnique: jest.fn<Promise<AuthenticatedUser | null>, [unknown]>(),
    create: jest.fn<Promise<AuthenticatedUser>, [unknown]>(),
    update: jest.fn<Promise<AuthenticatedUser>, [unknown]>(),
  };
}

function expectNoUserQueries(delegate: MockUserDelegate): void {
  expect(delegate.findUnique).not.toHaveBeenCalled();
  expect(delegate.create).not.toHaveBeenCalled();
  expect(delegate.update).not.toHaveBeenCalled();
}

describe("AuthUserService", () => {
  let mockUser: MockUserDelegate;
  let service: AuthUserService;

  beforeEach(() => {
    mockUser = createMockPrismaUser();
    const prisma = { user: mockUser } as unknown as PrismaService;
    service = new AuthUserService(prisma);
  });

  it("creates a new user with role USER when no row exists", async () => {
    const created: AuthenticatedUser = {
      id: USER_ID,
      email: "new@example.com",
      role: UserRole.USER,
    };
    mockUser.findUnique.mockResolvedValueOnce(null);
    mockUser.create.mockResolvedValueOnce(created);

    const result = await service.provisionOrLoadUser({ id: USER_ID, email: "new@example.com" });

    expect(result).toEqual(created);
    expect(mockUser.findUnique).toHaveBeenCalledWith({
      where: { id: USER_ID },
      select: { id: true, email: true, role: true },
    });
    expect(mockUser.create).toHaveBeenCalledWith({
      data: { id: USER_ID, email: "new@example.com", role: UserRole.USER },
      select: { id: true, email: true, role: true },
    });
    expect(mockUser.update).not.toHaveBeenCalled();
  });

  it("returns existing user with zero create or update writes when email is unchanged", async () => {
    const existing: AuthenticatedUser = {
      id: ADMIN_ID,
      email: "admin@example.com",
      role: UserRole.ADMIN,
    };
    mockUser.findUnique.mockResolvedValueOnce(existing);

    const result = await service.provisionOrLoadUser({ id: ADMIN_ID, email: "admin@example.com" });

    expect(result).toEqual(existing);
    expect(mockUser.create).not.toHaveBeenCalled();
    expect(mockUser.update).not.toHaveBeenCalled();
  });

  it("updates only email (never role) when existing user email changes and preserves ADMIN role", async () => {
    const existing: AuthenticatedUser = {
      id: ADMIN_ID,
      email: "old-admin@example.com",
      role: UserRole.ADMIN,
    };
    const updated: AuthenticatedUser = {
      id: ADMIN_ID,
      email: "New-Admin@Example.com",
      role: UserRole.ADMIN,
    };
    mockUser.findUnique.mockResolvedValueOnce(existing);
    mockUser.update.mockResolvedValueOnce(updated);

    const result = await service.provisionOrLoadUser({
      id: ADMIN_ID,
      email: "New-Admin@Example.com",
    });

    expect(result).toEqual(updated);
    expect(mockUser.create).not.toHaveBeenCalled();
    expect(mockUser.update).toHaveBeenCalledWith({
      where: { id: ADMIN_ID },
      data: { email: "New-Admin@Example.com" },
      select: { id: true, email: true, role: true },
    });
    const updateCallArg = mockUser.update.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(Object.keys(updateCallArg.data)).toEqual(["email"]);
  });

  it("treats email comparison as exact match (case change triggers email-only update)", async () => {
    mockUser.findUnique.mockResolvedValueOnce({
      id: USER_ID,
      email: "alice@example.com",
      role: UserRole.USER,
    });
    mockUser.update.mockResolvedValueOnce({
      id: USER_ID,
      email: "Alice@Example.com",
      role: UserRole.USER,
    });

    const result = await service.provisionOrLoadUser({
      id: USER_ID,
      email: "Alice@Example.com",
    });

    expect(result.email).toBe("Alice@Example.com");
    expect(mockUser.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { email: "Alice@Example.com" },
      select: { id: true, email: true, role: true },
    });
  });

  it("reloads and returns existing row without update on P2002 create race with same email", async () => {
    const racedRow: AuthenticatedUser = {
      id: USER_ID,
      email: "raced@example.com",
      role: UserRole.USER,
    };
    mockUser.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(racedRow);
    mockUser.create.mockRejectedValueOnce({ code: "P2002" });

    const result = await service.provisionOrLoadUser({ id: USER_ID, email: "raced@example.com" });

    expect(result).toEqual(racedRow);
    expect(mockUser.findUnique).toHaveBeenCalledTimes(2);
    expect(mockUser.update).not.toHaveBeenCalled();
  });

  it("reloads and updates email preserving role on P2002 create race with different email", async () => {
    const racedRow: AuthenticatedUser = {
      id: ADMIN_ID,
      email: "old-raced@example.com",
      role: UserRole.ADMIN,
    };
    const updatedRow: AuthenticatedUser = {
      id: ADMIN_ID,
      email: "new-raced@example.com",
      role: UserRole.ADMIN,
    };
    mockUser.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(racedRow);
    mockUser.create.mockRejectedValueOnce({ code: "P2002" });
    mockUser.update.mockResolvedValueOnce(updatedRow);

    const result = await service.provisionOrLoadUser({
      id: ADMIN_ID,
      email: "new-raced@example.com",
    });

    expect(result).toEqual(updatedRow);
    expect(mockUser.update).toHaveBeenCalledWith({
      where: { id: ADMIN_ID },
      data: { email: "new-raced@example.com" },
      select: { id: true, email: true, role: true },
    });
  });

  it("throws non-leaky ConflictException on P2002 create when email belongs to another id", async () => {
    mockUser.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mockUser.create.mockRejectedValueOnce({ code: "P2002" });

    try {
      await service.provisionOrLoadUser({ id: USER_ID, email: "taken@example.com" });
      throw new Error("Expected ConflictException");
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      const message = (error as Error).message;
      expect(message).toBe("User account conflicts with an existing record");
      expect(message).not.toContain(USER_ID);
      expect(message).not.toContain("taken@example.com");
      expect(message).not.toContain("P2002");
    }
  });

  it("returns reloaded row on P2002 update race when reloaded email already matches", async () => {
    mockUser.findUnique
      .mockResolvedValueOnce({
        id: ADMIN_ID,
        email: "old@example.com",
        role: UserRole.ADMIN,
      })
      .mockResolvedValueOnce({
        id: ADMIN_ID,
        email: "new@example.com",
        role: UserRole.ADMIN,
      });
    mockUser.update.mockRejectedValueOnce({ code: "P2002" });

    const result = await service.provisionOrLoadUser({ id: ADMIN_ID, email: "new@example.com" });

    expect(result).toEqual({
      id: ADMIN_ID,
      email: "new@example.com",
      role: UserRole.ADMIN,
    });
  });

  it("throws non-leaky ConflictException on P2002 update when email belongs to another id", async () => {
    mockUser.findUnique
      .mockResolvedValueOnce({
        id: USER_ID,
        email: "old@example.com",
        role: UserRole.USER,
      })
      .mockResolvedValueOnce({
        id: USER_ID,
        email: "old@example.com",
        role: UserRole.USER,
      });
    mockUser.update.mockRejectedValueOnce({ code: "P2002" });

    try {
      await service.provisionOrLoadUser({ id: USER_ID, email: "other-users-email@example.com" });
      throw new Error("Expected ConflictException");
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      const message = (error as Error).message;
      expect(message).toBe("User account conflicts with an existing record");
      expect(message).not.toContain(USER_ID);
      expect(message).not.toContain(OTHER_USER_ID);
      expect(message).not.toContain("other-users-email@example.com");
      expect(message).not.toContain("P2002");
    }
  });

  it("rethrows unexpected non-P2002 database errors unchanged", async () => {
    const dbError = new Error("connection terminated");
    mockUser.findUnique.mockResolvedValueOnce(null);
    mockUser.create.mockRejectedValueOnce(dbError);

    await expect(
      service.provisionOrLoadUser({ id: USER_ID, email: "error@example.com" }),
    ).rejects.toBe(dbError);
  });
});

describe("@Roles() metadata and RolesGuard unit behavior", () => {
  it("exports ROLES_KEY and stores roles metadata on classes and handlers", () => {
    expect(ROLES_KEY).toBe("roles");
    expect(Reflect.getMetadata(ROLES_KEY, AdminClassController)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(ROLES_KEY, AdminClassController.prototype.getUserOverride)).toEqual([
      UserRole.USER,
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, AdminMethodController.prototype.getOnlyAdmin)).toEqual([
      UserRole.ADMIN,
    ]);
    expect(
      Reflect.getMetadata(ROLES_KEY, AdminMethodController.prototype.getNoRoles),
    ).toBeUndefined();
    expect(Reflect.getMetadata(ROLES_KEY, AdminMethodController.prototype.getEmptyRoles)).toEqual(
      [],
    );
  });

  it("fails closed with ForbiddenException when @Public() is combined with @Roles(ADMIN) and user is missing", () => {
    const guard = new RolesGuard(new Reflector());
    const context = {
      getHandler: () => MisconfiguredController.prototype.getPublicAdmin,
      getClass: () => MisconfiguredController,
      switchToHttp: () => ({ getRequest: () => ({}) }),
    };

    expect(() => guard.canActivate(context as never)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context as never)).toThrow("Insufficient permissions");
  });

  it("fails closed with ForbiddenException for empty @Roles() even when user is ADMIN", () => {
    const guard = new RolesGuard(new Reflector());
    const context = {
      getHandler: () => AdminMethodController.prototype.getEmptyRoles,
      getClass: () => AdminMethodController,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { id: ADMIN_ID, email: "admin@example.com", role: UserRole.ADMIN },
        }),
      }),
    };

    expect(() => guard.canActivate(context as never)).toThrow(ForbiddenException);
  });
});

describe("@CurrentUser(), @Roles(), and RolesGuard HTTP behavior", () => {
  let onModuleInitSpy: jest.SpyInstance;
  let onModuleDestroySpy: jest.SpyInstance;
  let jwksServer: Server;
  let jwksBaseUrl: string;
  let issuer: string;
  let privateKey: KeyLike;
  let app: INestApplication;
  let apiUrl: string;
  let mockUser: MockUserDelegate;
  let usersStore: Map<string, AuthenticatedUser>;

  async function signUserJwt(
    sub: string,
    email: string,
    extraClaims: Record<string, unknown> = {},
  ): Promise<string> {
    return new SignJWT({ email, ...extraClaims })
      .setProtectedHeader({ alg: "ES256", kid: ES256_KID })
      .setIssuer(issuer)
      .setAudience("authenticated")
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
  }

  function resetMockStore(): void {
    usersStore.clear();
    mockUser.findUnique.mockReset();
    mockUser.create.mockReset();
    mockUser.update.mockReset();

    mockUser.findUnique.mockImplementation(async (args: unknown) => {
      const { where } = args as { where: { id: string } };
      const existing = usersStore.get(where.id);
      return existing ? { ...existing } : null;
    });
    mockUser.create.mockImplementation(async (args: unknown) => {
      const { data } = args as { data: AuthenticatedUser };
      const row: AuthenticatedUser = { id: data.id, email: data.email, role: data.role };
      usersStore.set(row.id, row);
      return { ...row };
    });
    mockUser.update.mockImplementation(async (args: unknown) => {
      const { where, data } = args as { where: { id: string }; data: Partial<AuthenticatedUser> };
      const existing = usersStore.get(where.id);
      if (!existing) {
        throw new Error("Mock record not found");
      }
      const next: AuthenticatedUser = {
        id: existing.id,
        email: data.email ?? existing.email,
        role: data.role ?? existing.role,
      };
      usersStore.set(next.id, next);
      return { ...next };
    });
  }

  beforeAll(async () => {
    onModuleInitSpy = jest.spyOn(PrismaService.prototype, "onModuleInit").mockResolvedValue();
    onModuleDestroySpy = jest.spyOn(PrismaService.prototype, "onModuleDestroy").mockResolvedValue();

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

    usersStore = new Map<string, AuthenticatedUser>();
    mockUser = createMockPrismaUser();
    resetMockStore();

    @Module({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          skipProcessEnv: true,
          validate: () =>
            validateEnv({
              DATABASE_URL,
              SUPABASE_URL: jwksBaseUrl,
            }),
        }),
        AuthModule,
      ],
      controllers: [
        ProfileController,
        AdminClassController,
        AdminMethodController,
        MisconfiguredController,
      ],
    })
    class TestRolesModule {}

    app = await NestFactory.create(TestRolesModule, { logger: false });
    Object.defineProperty(app.get(PrismaService), "user", {
      value: mockUser,
      configurable: true,
      writable: true,
    });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    apiUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    resetMockStore();
  });

  afterAll(async () => {
    await app?.close();
    onModuleInitSpy?.mockRestore();
    onModuleDestroySpy?.mockRestore();
    if (jwksServer) {
      await new Promise<void>((resolve, reject) => {
        jwksServer.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it("injects full user and individual id/email/role properties via @CurrentUser()", async () => {
    const token = await signUserJwt(USER_ID, "current@example.com", { role: "ADMIN" });

    const response = await fetch(`${apiUrl}/api/profile/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      hasUser: true,
      user: { id: USER_ID, email: "current@example.com", role: UserRole.USER },
      id: USER_ID,
      email: "current@example.com",
      role: UserRole.USER,
    });
  });

  it("returns undefined for @CurrentUser() and property selectors on @Public() routes with zero DB calls", async () => {
    const response = await fetch(`${apiUrl}/api/profile/public-me`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      hasUser: false,
      user: null,
      id: null,
      email: null,
      role: null,
    });
    expectNoUserQueries(mockUser);
  });

  it("returns 401 when unauthenticated caller requests class-level or method-level @Roles(ADMIN)", async () => {
    const classResp = await fetch(`${apiUrl}/api/admin/class/summary`);
    const methodResp = await fetch(`${apiUrl}/api/admin/method/only-admin`);

    expect(classResp.status).toBe(401);
    expect(methodResp.status).toBe(401);
    expectNoUserQueries(mockUser);
  });

  it("returns 403 for DB USER on class-level and method-level @Roles(ADMIN) despite spoofed JWT, body, header, and query", async () => {
    usersStore.set(USER_ID, {
      id: USER_ID,
      email: "user@example.com",
      role: UserRole.USER,
    });
    const token = await signUserJwt(USER_ID, "user@example.com", { role: "ADMIN" });

    const classGet = await fetch(`${apiUrl}/api/admin/class/summary?role=ADMIN`, {
      headers: { Authorization: `Bearer ${token}`, "x-role": "ADMIN" },
    });
    const classPost = await fetch(`${apiUrl}/api/admin/class/action?role=ADMIN`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "x-role": "ADMIN",
      },
      body: JSON.stringify({ role: "ADMIN" }),
    });
    const methodGet = await fetch(`${apiUrl}/api/admin/method/only-admin?role=ADMIN`, {
      headers: { Authorization: `Bearer ${token}`, "x-role": "ADMIN" },
    });
    const methodPost = await fetch(`${apiUrl}/api/admin/method/mutate?role=ADMIN`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "x-role": "ADMIN",
      },
      body: JSON.stringify({ role: "ADMIN" }),
    });

    for (const resp of [classGet, classPost, methodGet, methodPost]) {
      expect(resp.status).toBe(403);
      const body = (await resp.json()) as { statusCode: number; message: string };
      expect(body.statusCode).toBe(403);
      expect(body.message).toBe("Insufficient permissions");
    }
  });

  it("returns 200 for DB ADMIN on class-level and method-level @Roles(ADMIN) even when JWT claims USER", async () => {
    usersStore.set(ADMIN_ID, {
      id: ADMIN_ID,
      email: "admin@example.com",
      role: UserRole.ADMIN,
    });
    const token = await signUserJwt(ADMIN_ID, "admin@example.com", { role: "USER" });

    const classGet = await fetch(`${apiUrl}/api/admin/class/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const classPost = await fetch(`${apiUrl}/api/admin/class/action`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "USER" }),
    });
    const methodGet = await fetch(`${apiUrl}/api/admin/method/only-admin`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(classGet.status).toBe(200);
    expect(await classGet.json()).toEqual({
      ok: true,
      user: { id: ADMIN_ID, email: "admin@example.com", role: UserRole.ADMIN },
    });
    expect(classPost.status).toBe(200);
    expect(await classPost.json()).toEqual({
      ok: true,
      role: UserRole.ADMIN,
      bodyReceived: { role: "USER" },
    });
    expect(methodGet.status).toBe(200);
    expect(await methodGet.json()).toEqual({ ok: true, role: UserRole.ADMIN });
  });

  it("allows handler-level @Roles(USER) to override class-level @Roles(ADMIN)", async () => {
    const token = await signUserJwt(USER_ID, "user@example.com");

    const response = await fetch(`${apiUrl}/api/admin/class/user-override`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, role: UserRole.USER });
  });

  it("passes through routes without @Roles for authenticated USER", async () => {
    const token = await signUserJwt(USER_ID, "user@example.com");

    const response = await fetch(`${apiUrl}/api/admin/method/no-roles-required`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, role: UserRole.USER });
  });

  it("fails closed with 403 and zero DB calls on @Public() + @Roles(ADMIN) without token", async () => {
    const response = await fetch(`${apiUrl}/api/misconfigured/public-admin`);

    expect(response.status).toBe(403);
    const body = (await response.json()) as { statusCode: number; message: string };
    expect(body.statusCode).toBe(403);
    expect(body.message).toBe("Insufficient permissions");
    expectNoUserQueries(mockUser);
  });

  it("fails closed with 403 on empty @Roles() even for DB ADMIN", async () => {
    usersStore.set(ADMIN_ID, {
      id: ADMIN_ID,
      email: "admin@example.com",
      role: UserRole.ADMIN,
    });
    const token = await signUserJwt(ADMIN_ID, "admin@example.com");

    const response = await fetch(`${apiUrl}/api/admin/method/empty-roles`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(403);
    const body = (await response.json()) as { statusCode: number; message: string };
    expect(body.statusCode).toBe(403);
    expect(body.message).toBe("Insufficient permissions");
  });
});
