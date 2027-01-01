import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { SourceHealthStatus, UserRole } from "../../src/generated/prisma/enums";
import { SeedAdminConflictError, seedDatabase } from "../../src/prisma/seed-logic";

const connectionString = process.env.DATABASE_URL_TEST;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL_TEST must be defined to run integration tests (see apps/api/.env.example).",
  );
}

const SEEDED_SLUGS = ["linkedin", "himalayas", "indeed"] as const;

const ADMIN_ONE = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "seed-admin-1@example.com",
} as const;

const ADMIN_TWO = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "seed-admin-2@example.com",
} as const;

const CONFLICT_USER_ID = "33333333-3333-4333-8333-333333333333";

const TEST_USER_IDS = [ADMIN_ONE.id, ADMIN_TWO.id, CONFLICT_USER_ID];
const TEST_USER_EMAILS = [
  ADMIN_ONE.email,
  ADMIN_TWO.email,
  "previous-email@example.com",
  "promoted.admin@example.com",
  "admin2.conflict@example.com",
];

describe("seedDatabase integration", () => {
  let prisma: PrismaClient;

  async function cleanupSeededSlice(): Promise<void> {
    await prisma.user.deleteMany({
      where: {
        OR: [
          { id: { in: TEST_USER_IDS } },
          ...TEST_USER_EMAILS.map((email) => ({
            email: { equals: email, mode: "insensitive" as const },
          })),
        ],
      },
    });
    await prisma.source.deleteMany({
      where: { slug: { in: [...SEEDED_SLUGS] } },
    });
  }

  beforeAll(async () => {
    const adapter = new PrismaPg({ connectionString });
    prisma = new PrismaClient({ adapter });
    await prisma.$connect();
  });

  beforeEach(async () => {
    await cleanupSeededSlice();
  });

  afterAll(async () => {
    await cleanupSeededSlice();
    await prisma.$disconnect();
  });

  it("creates the 3 initial sources and both ADMIN users from an empty seeded slice", async () => {
    const summary = await seedDatabase(prisma, [ADMIN_ONE, ADMIN_TWO]);

    expect(summary).toEqual({ sourcesCount: 3, adminsCount: 2 });

    const sources = await prisma.source.findMany({
      where: { slug: { in: [...SEEDED_SLUGS] } },
      orderBy: { slug: "asc" },
      select: { slug: true, name: true, isActive: true },
    });
    expect(sources).toEqual([
      { slug: "himalayas", name: "Himalayas", isActive: false },
      { slug: "indeed", name: "Indeed", isActive: false },
      { slug: "linkedin", name: "LinkedIn", isActive: true },
    ]);

    const users = await prisma.user.findMany({
      where: { id: { in: [ADMIN_ONE.id, ADMIN_TWO.id] } },
      orderBy: { id: "asc" },
      select: { id: true, email: true, role: true },
    });
    expect(users).toEqual([
      { id: ADMIN_ONE.id, email: ADMIN_ONE.email, role: UserRole.ADMIN },
      { id: ADMIN_TWO.id, email: ADMIN_TWO.email, role: UserRole.ADMIN },
    ]);
  });

  it("is idempotent when executed twice with the same input", async () => {
    const firstSummary = await seedDatabase(prisma, [ADMIN_ONE, ADMIN_TWO]);
    const sourcesAfterFirstRun = await prisma.source.findMany({
      where: { slug: { in: [...SEEDED_SLUGS] } },
      orderBy: { slug: "asc" },
      select: { id: true, slug: true },
    });

    const secondSummary = await seedDatabase(prisma, [ADMIN_ONE, ADMIN_TWO]);
    const sourcesAfterSecondRun = await prisma.source.findMany({
      where: { slug: { in: [...SEEDED_SLUGS] } },
      orderBy: { slug: "asc" },
      select: { id: true, slug: true },
    });

    const usersCount = await prisma.user.count({
      where: {
        OR: [
          { id: { in: [ADMIN_ONE.id, ADMIN_TWO.id] } },
          { email: { in: [ADMIN_ONE.email, ADMIN_TWO.email] } },
        ],
      },
    });

    expect(firstSummary).toEqual({ sourcesCount: 3, adminsCount: 2 });
    expect(secondSummary).toEqual({ sourcesCount: 3, adminsCount: 2 });
    expect(sourcesAfterSecondRun).toEqual(sourcesAfterFirstRun);
    expect(sourcesAfterSecondRun).toHaveLength(3);
    expect(usersCount).toBe(2);
  });

  it("updates source name while preserving operational fields on re-run", async () => {
    await seedDatabase(prisma, [ADMIN_ONE]);

    const lastSuccessAt = new Date("2026-01-10T10:00:00.000Z");
    const lastJobFoundAt = new Date("2026-01-09T09:00:00.000Z");
    const lastAlertedAt = new Date("2026-01-10T11:00:00.000Z");

    await prisma.source.update({
      where: { slug: "linkedin" },
      data: {
        name: "Old LinkedIn Name",
        isActive: false,
        healthStatus: SourceHealthStatus.DOWN,
        consecutiveFailures: 5,
        lastSuccessAt,
        lastJobFoundAt,
        lastAlertedAt,
      },
    });

    await prisma.source.update({
      where: { slug: "himalayas" },
      data: {
        isActive: true,
        healthStatus: SourceHealthStatus.DEGRADED,
        consecutiveFailures: 2,
      },
    });

    await seedDatabase(prisma, [ADMIN_ONE]);

    const linkedin = await prisma.source.findUniqueOrThrow({ where: { slug: "linkedin" } });
    expect(linkedin.name).toBe("LinkedIn");
    expect(linkedin.isActive).toBe(false);
    expect(linkedin.healthStatus).toBe(SourceHealthStatus.DOWN);
    expect(linkedin.consecutiveFailures).toBe(5);
    expect(linkedin.lastSuccessAt).toEqual(lastSuccessAt);
    expect(linkedin.lastJobFoundAt).toEqual(lastJobFoundAt);
    expect(linkedin.lastAlertedAt).toEqual(lastAlertedAt);

    const himalayas = await prisma.source.findUniqueOrThrow({ where: { slug: "himalayas" } });
    expect(himalayas.name).toBe("Himalayas");
    expect(himalayas.isActive).toBe(true);
    expect(himalayas.healthStatus).toBe(SourceHealthStatus.DEGRADED);
    expect(himalayas.consecutiveFailures).toBe(2);
  });

  it("promotes an existing USER to ADMIN, lowercases the updated email, and preserves createdAt and Telegram fields", async () => {
    const createdAt = new Date("2025-05-15T08:30:00.000Z");
    const telegramTokenExpiresAt = new Date("2027-06-01T12:00:00.000Z");

    await prisma.user.create({
      data: {
        id: ADMIN_ONE.id,
        email: "previous-email@example.com",
        role: UserRole.USER,
        telegramChatId: "123456789",
        telegramLinkToken: "tok-seed-test-001",
        telegramTokenExpiresAt,
        createdAt,
      },
    });

    await seedDatabase(prisma, [{ id: ADMIN_ONE.id, email: "Promoted.Admin@Example.COM" }]);

    const updatedUser = await prisma.user.findUniqueOrThrow({ where: { id: ADMIN_ONE.id } });
    expect(updatedUser.role).toBe(UserRole.ADMIN);
    expect(updatedUser.email).toBe("promoted.admin@example.com");
    expect(updatedUser.telegramChatId).toBe("123456789");
    expect(updatedUser.telegramLinkToken).toBe("tok-seed-test-001");
    expect(updatedUser.telegramTokenExpiresAt).toEqual(telegramTokenExpiresAt);
    expect(updatedUser.createdAt).toEqual(createdAt);
  });

  it("fails with SeedAdminConflictError and rolls back all writes when a lowercase email belongs to a different id", async () => {
    await prisma.user.create({
      data: {
        id: CONFLICT_USER_ID,
        email: ADMIN_TWO.email,
        role: UserRole.USER,
        telegramChatId: "987654321",
      },
    });

    try {
      await seedDatabase(prisma, [ADMIN_ONE, ADMIN_TWO]);
      throw new Error("Expected seedDatabase to throw SeedAdminConflictError");
    } catch (error) {
      expect(error).toBeInstanceOf(SeedAdminConflictError);
      expect((error as Error).message).toMatch(/entry #2/i);
      expect((error as Error).message).not.toContain(ADMIN_TWO.email);
      expect((error as Error).message).not.toContain(CONFLICT_USER_ID);
    }

    const existingUser = await prisma.user.findUniqueOrThrow({ where: { id: CONFLICT_USER_ID } });
    expect(existingUser.email).toBe(ADMIN_TWO.email);
    expect(existingUser.role).toBe(UserRole.USER);
    expect(existingUser.telegramChatId).toBe("987654321");

    const seededSourcesCount = await prisma.source.count({
      where: { slug: { in: [...SEEDED_SLUGS] } },
    });
    const firstAdmin = await prisma.user.findUnique({ where: { id: ADMIN_ONE.id } });

    expect(seededSourcesCount).toBe(0);
    expect(firstAdmin).toBeNull();
  });

  it("fails with SeedAdminConflictError and rolls back all writes when a mixed-case email belongs to a different id", async () => {
    await prisma.user.create({
      data: {
        id: CONFLICT_USER_ID,
        email: "Admin2.Conflict@Example.COM",
        role: UserRole.USER,
      },
    });

    try {
      await seedDatabase(prisma, [
        ADMIN_ONE,
        { id: ADMIN_TWO.id, email: "admin2.conflict@example.com" },
      ]);
      throw new Error("Expected seedDatabase to throw SeedAdminConflictError");
    } catch (error) {
      expect(error).toBeInstanceOf(SeedAdminConflictError);
      expect((error as Error).message).toMatch(/entry #2/i);
      expect((error as Error).message).not.toContain("Admin2.Conflict@Example.COM");
      expect((error as Error).message).not.toContain("admin2.conflict@example.com");
      expect((error as Error).message).not.toContain(CONFLICT_USER_ID);
    }

    const existingUser = await prisma.user.findUniqueOrThrow({ where: { id: CONFLICT_USER_ID } });
    expect(existingUser.email).toBe("Admin2.Conflict@Example.COM");
    expect(existingUser.role).toBe(UserRole.USER);

    const seededSourcesCount = await prisma.source.count({
      where: { slug: { in: [...SEEDED_SLUGS] } },
    });
    const firstAdmin = await prisma.user.findUnique({ where: { id: ADMIN_ONE.id } });

    expect(seededSourcesCount).toBe(0);
    expect(firstAdmin).toBeNull();
  });
});
