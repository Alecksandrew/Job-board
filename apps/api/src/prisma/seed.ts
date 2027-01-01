import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { SeedValidationError, parseSeedAdmins, seedDatabase } from "./seed-logic";

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new SeedValidationError("DATABASE_URL is required and cannot be empty.");
  }

  const admins = parseSeedAdmins(process.env.SEED_ADMINS);
  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const summary = await seedDatabase(prisma, admins);
    console.log(`Seed completed: ${summary.sourcesCount} sources, ${summary.adminsCount} admins.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown seed error.";
  console.error(`Seed failed: ${message}`);
  process.exitCode = 1;
});
