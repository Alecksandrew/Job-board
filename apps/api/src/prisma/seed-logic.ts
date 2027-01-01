import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client";
import { UserRole } from "../generated/prisma/enums";

export type SeedAdmin = {
  id: string;
  email: string;
};

export type InitialSource = {
  slug: "linkedin" | "himalayas" | "indeed";
  name: string;
  isActive: boolean;
};

export type SeedSummary = {
  sourcesCount: number;
  adminsCount: number;
};

export const INITIAL_SOURCES: readonly InitialSource[] = [
  { slug: "linkedin", name: "LinkedIn", isActive: true },
  { slug: "himalayas", name: "Himalayas", isActive: false },
  { slug: "indeed", name: "Indeed", isActive: false },
] as const;

export class SeedValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedValidationError";
  }
}

export class SeedAdminConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedAdminConflictError";
  }
}

const uuidSchema = z.uuid();
const emailSchema = z.email();

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export function parseSeedAdmins(raw: string | undefined): SeedAdmin[] {
  if (raw === undefined || raw.trim().length === 0) {
    throw new SeedValidationError("SEED_ADMINS is required and cannot be empty.");
  }

  const rawEntries = raw.split(",");
  const seenIds = new Set<string>();
  const seenEmails = new Set<string>();
  const admins: SeedAdmin[] = [];

  for (const [index, rawEntry] of rawEntries.entries()) {
    const entryNumber = index + 1;
    const entry = rawEntry.trim();

    if (entry.length === 0) {
      throw new SeedValidationError(`Invalid SEED_ADMINS entry #${entryNumber}: entry is empty.`);
    }

    const parts = entry.split(":");
    if (parts.length !== 2) {
      throw new SeedValidationError(
        `Invalid SEED_ADMINS entry #${entryNumber}: expected <uuid>:<email> format with exactly one ':' separator.`,
      );
    }

    const [rawIdPart = "", rawEmailPart = ""] = parts;
    const rawId = rawIdPart.trim();
    const rawEmail = rawEmailPart.trim();

    if (rawId.length === 0) {
      throw new SeedValidationError(`Invalid SEED_ADMINS entry #${entryNumber}: UUID is empty.`);
    }

    if (rawEmail.length === 0) {
      throw new SeedValidationError(`Invalid SEED_ADMINS entry #${entryNumber}: email is empty.`);
    }

    if (!uuidSchema.safeParse(rawId).success) {
      throw new SeedValidationError(
        `Invalid SEED_ADMINS entry #${entryNumber}: invalid RFC 9562/4122 UUID.`,
      );
    }

    if (!emailSchema.safeParse(rawEmail).success) {
      throw new SeedValidationError(`Invalid SEED_ADMINS entry #${entryNumber}: invalid email.`);
    }

    const id = rawId.toLowerCase();
    const email = rawEmail.toLowerCase();

    if (seenIds.has(id)) {
      throw new SeedValidationError(
        `Invalid SEED_ADMINS entry #${entryNumber}: duplicate admin id.`,
      );
    }

    if (seenEmails.has(email)) {
      throw new SeedValidationError(
        `Invalid SEED_ADMINS entry #${entryNumber}: duplicate admin email.`,
      );
    }

    seenIds.add(id);
    seenEmails.add(email);
    admins.push({ id, email });
  }

  return admins;
}

export async function seedDatabase(
  prisma: PrismaClient,
  admins: readonly SeedAdmin[],
): Promise<SeedSummary> {
  await prisma.$transaction(async (tx) => {
    for (const source of INITIAL_SOURCES) {
      await tx.source.upsert({
        where: { slug: source.slug },
        create: {
          slug: source.slug,
          name: source.name,
          isActive: source.isActive,
        },
        update: {
          name: source.name,
        },
      });
    }

    for (const [index, admin] of admins.entries()) {
      const entryNumber = index + 1;
      const adminId = admin.id.toLowerCase();
      const adminEmail = admin.email.toLowerCase();

      const existingByEmail = await tx.user.findFirst({
        where: {
          email: {
            equals: adminEmail,
            mode: "insensitive",
          },
        },
        select: { id: true },
      });

      if (existingByEmail && existingByEmail.id.toLowerCase() !== adminId) {
        throw new SeedAdminConflictError(
          `Admin entry #${entryNumber} conflicts with an existing user using the same email and a different id.`,
        );
      }

      try {
        await tx.user.upsert({
          where: { id: adminId },
          create: {
            id: adminId,
            email: adminEmail,
            role: UserRole.ADMIN,
          },
          update: {
            email: adminEmail,
            role: UserRole.ADMIN,
          },
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new SeedAdminConflictError(
            `Admin entry #${entryNumber} conflicts with an existing user due to a unique constraint violation.`,
          );
        }
        throw error;
      }
    }
  });

  return {
    sourcesCount: INITIAL_SOURCES.length,
    adminsCount: admins.length,
  };
}
