import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateEnv } from "../src/config/env.validation";
import type { PrismaClient } from "../src/generated/prisma/client";
import {
  INITIAL_SOURCES,
  SeedAdminConflictError,
  SeedValidationError,
  parseSeedAdmins,
  seedDatabase,
} from "../src/prisma/seed-logic";

const ADMIN_ONE_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_TWO_ID = "22222222-2222-4222-8222-222222222222";
const ADMIN_ONE_EMAIL = "admin1@example.com";
const ADMIN_TWO_EMAIL = "admin2@example.com";

function captureSeedValidationError(raw: string | undefined): SeedValidationError {
  try {
    parseSeedAdmins(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(SeedValidationError);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe("SeedValidationError");
    return error as SeedValidationError;
  }

  throw new Error("Expected parseSeedAdmins to throw SeedValidationError");
}

describe("INITIAL_SOURCES", () => {
  it("defines linkedin (active), himalayas (inactive), and indeed (inactive)", () => {
    expect(INITIAL_SOURCES).toHaveLength(3);
    expect(INITIAL_SOURCES).toEqual([
      { slug: "linkedin", name: "LinkedIn", isActive: true },
      { slug: "himalayas", name: "Himalayas", isActive: false },
      { slug: "indeed", name: "Indeed", isActive: false },
    ]);
  });
});

describe("parseSeedAdmins", () => {
  it("parses a single valid admin pair", () => {
    const result = parseSeedAdmins(`${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL}`);

    expect(result).toEqual([{ id: ADMIN_ONE_ID, email: ADMIN_ONE_EMAIL }]);
  });

  it("parses multiple valid admin pairs in order", () => {
    const result = parseSeedAdmins(
      `${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL},${ADMIN_TWO_ID}:${ADMIN_TWO_EMAIL}`,
    );

    expect(result).toEqual([
      { id: ADMIN_ONE_ID, email: ADMIN_ONE_EMAIL },
      { id: ADMIN_TWO_ID, email: ADMIN_TWO_EMAIL },
    ]);
  });

  it("trims whitespace around entries, IDs, and emails", () => {
    const result = parseSeedAdmins(
      `  ${ADMIN_ONE_ID} : ${ADMIN_ONE_EMAIL}  ,  \t${ADMIN_TWO_ID} : ${ADMIN_TWO_EMAIL}\n `,
    );

    expect(result).toEqual([
      { id: ADMIN_ONE_ID, email: ADMIN_ONE_EMAIL },
      { id: ADMIN_TWO_ID, email: ADMIN_TWO_EMAIL },
    ]);
  });

  it("normalizes both UUIDs and emails to lowercase", () => {
    const result = parseSeedAdmins("11111111-AAAA-4111-8111-BBBBBBBBBBBB:Admin.One@Example.COM");

    expect(result).toEqual([
      { id: "11111111-aaaa-4111-8111-bbbbbbbbbbbb", email: "admin.one@example.com" },
    ]);
  });

  it.each([
    { label: "undefined", raw: undefined },
    { label: "empty string", raw: "" },
    { label: "whitespace only", raw: "   \t  " },
  ])("rejects missing or blank SEED_ADMINS ($label)", ({ raw }) => {
    const error = captureSeedValidationError(raw);

    expect(error.message.length).toBeGreaterThan(0);
  });

  it.each([
    {
      label: "missing colon",
      raw: `${ADMIN_ONE_ID} ${ADMIN_ONE_EMAIL}`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_ONE_EMAIL],
    },
    {
      label: "extra colon",
      raw: `${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL}:extra`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_ONE_EMAIL, "extra"],
    },
    {
      label: "leading comma",
      raw: `,${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL}`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_ONE_EMAIL],
    },
    {
      label: "trailing comma",
      raw: `${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL},`,
      expectedEntry: /entry #2/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_ONE_EMAIL],
    },
    {
      label: "double comma (empty entry)",
      raw: `${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL},,${ADMIN_TWO_ID}:${ADMIN_TWO_EMAIL}`,
      expectedEntry: /entry #2/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_ONE_EMAIL, ADMIN_TWO_ID, ADMIN_TWO_EMAIL],
    },
    {
      label: "whitespace-only entry",
      raw: `${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL},   ,${ADMIN_TWO_ID}:${ADMIN_TWO_EMAIL}`,
      expectedEntry: /entry #2/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_ONE_EMAIL, ADMIN_TWO_ID, ADMIN_TWO_EMAIL],
    },
    {
      label: "empty id",
      raw: `:${ADMIN_ONE_EMAIL}`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_EMAIL],
    },
    {
      label: "whitespace-only id",
      raw: `   :${ADMIN_ONE_EMAIL}`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_EMAIL],
    },
    {
      label: "empty email",
      raw: `${ADMIN_ONE_ID}:`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_ID],
    },
    {
      label: "whitespace-only email",
      raw: `${ADMIN_ONE_ID}:   `,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_ID],
    },
    {
      label: "invalid UUID string",
      raw: `not-a-uuid:${ADMIN_ONE_EMAIL}`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: ["not-a-uuid", ADMIN_ONE_EMAIL],
    },
    {
      label: "non-RFC-4122 UUID version/variant",
      raw: `00000000-0000-0000-0000-000000000001:${ADMIN_ONE_EMAIL}`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: ["00000000-0000-0000-0000-000000000001", ADMIN_ONE_EMAIL],
    },
    {
      label: "invalid email string",
      raw: `${ADMIN_ONE_ID}:not-an-email`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_ID, "not-an-email"],
    },
    {
      label: "email without TLD",
      raw: `${ADMIN_ONE_ID}:admin@localhost`,
      expectedEntry: /entry #1/i,
      forbiddenFragments: [ADMIN_ONE_ID, "admin@localhost"],
    },
    {
      label: "duplicate id (exact)",
      raw: `${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL},${ADMIN_ONE_ID}:${ADMIN_TWO_EMAIL}`,
      expectedEntry: /entry #2/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_ONE_EMAIL, ADMIN_TWO_EMAIL],
    },
    {
      label: "duplicate id (case-variant)",
      raw: `11111111-aaaa-4111-8111-111111111111:${ADMIN_ONE_EMAIL},11111111-AAAA-4111-8111-111111111111:${ADMIN_TWO_EMAIL}`,
      expectedEntry: /entry #2/i,
      forbiddenFragments: [
        "11111111-aaaa-4111-8111-111111111111",
        "11111111-AAAA-4111-8111-111111111111",
        ADMIN_ONE_EMAIL,
        ADMIN_TWO_EMAIL,
      ],
    },
    {
      label: "duplicate email (exact)",
      raw: `${ADMIN_ONE_ID}:${ADMIN_ONE_EMAIL},${ADMIN_TWO_ID}:${ADMIN_ONE_EMAIL}`,
      expectedEntry: /entry #2/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_TWO_ID, ADMIN_ONE_EMAIL],
    },
    {
      label: "duplicate email (case-variant)",
      raw: `${ADMIN_ONE_ID}:Admin1@Example.COM,${ADMIN_TWO_ID}:admin1@example.com`,
      expectedEntry: /entry #2/i,
      forbiddenFragments: [ADMIN_ONE_ID, ADMIN_TWO_ID, "Admin1@Example.COM", "admin1@example.com"],
    },
  ])("rejects $label without leaking raw input", ({ raw, expectedEntry, forbiddenFragments }) => {
    const error = captureSeedValidationError(raw);

    expect(error.message).toMatch(expectedEntry);
    expect(error.message).not.toContain(raw);
    for (const fragment of forbiddenFragments) {
      expect(error.message).not.toContain(fragment);
    }
  });
});

describe("validateEnv independence from SEED_ADMINS", () => {
  it("succeeds when SEED_ADMINS is omitted", () => {
    const env = validateEnv({
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/job_board",
      SUPABASE_URL: "https://example.supabase.co",
    });

    expect(env.DATABASE_URL).toBe("postgresql://postgres:postgres@localhost:5432/job_board");
  });

  it("succeeds when SEED_ADMINS is explicitly undefined", () => {
    const env = validateEnv({
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/job_board",
      SUPABASE_URL: "https://example.supabase.co",
      SEED_ADMINS: undefined,
    });

    expect(env.DATABASE_URL).toBe("postgresql://postgres:postgres@localhost:5432/job_board");
  });
});

describe("apps/api/.env.example", () => {
  it("documents SEED_ADMINS using valid placeholder values only", () => {
    const envExamplePath = resolve(__dirname, "../.env.example");
    const content = readFileSync(envExamplePath, "utf8");
    const match = content.match(/^SEED_ADMINS=(.+)$/m);

    expect(match).not.toBeNull();

    const parsed = parseSeedAdmins(match![1]);
    expect(parsed.length).toBeGreaterThanOrEqual(1);

    for (const admin of parsed) {
      expect(admin.id).toMatch(/^00000000-0000-4000-8000-[0-9a-f]{12}$/);
      expect(admin.email).toMatch(/@example\.com$/);
    }
  });
});

describe("seedDatabase unique constraint error handling", () => {
  function createStubPrisma(upsertError: unknown): PrismaClient {
    const tx = {
      source: {
        upsert: async () => ({}),
      },
      user: {
        findFirst: async () => null,
        upsert: async () => {
          throw upsertError;
        },
      },
    };

    return {
      $transaction: async (callback: (client: typeof tx) => Promise<void>) => callback(tx),
    } as unknown as PrismaClient;
  }

  it("maps Prisma P2002 race errors to SeedAdminConflictError without leaking email or id", async () => {
    const prisma = createStubPrisma({ code: "P2002" });

    try {
      await seedDatabase(prisma, [{ id: ADMIN_ONE_ID, email: ADMIN_ONE_EMAIL }]);
      throw new Error("Expected seedDatabase to throw SeedAdminConflictError");
    } catch (error) {
      expect(error).toBeInstanceOf(SeedAdminConflictError);
      expect((error as Error).name).toBe("SeedAdminConflictError");
      expect((error as Error).message).toMatch(/entry #1/i);
      expect((error as Error).message).not.toContain(ADMIN_ONE_ID);
      expect((error as Error).message).not.toContain(ADMIN_ONE_EMAIL);
    }
  });

  it("rethrows non-P2002 errors unchanged", async () => {
    const unexpectedError = new Error("connection lost");
    const prisma = createStubPrisma(unexpectedError);

    await expect(seedDatabase(prisma, [{ id: ADMIN_ONE_ID, email: ADMIN_ONE_EMAIL }])).rejects.toBe(
      unexpectedError,
    );
  });
});
