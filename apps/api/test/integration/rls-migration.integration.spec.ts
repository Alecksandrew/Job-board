import "dotenv/config";
import { Client } from "pg";

const connectionString = process.env.DATABASE_URL_TEST;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL_TEST must be defined to run integration tests (see apps/api/.env.example).",
  );
}

describe("RLS migration", () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  it("enables RLS on every table in the public schema (except _prisma_migrations)", async () => {
    const result = await client.query<{ tablename: string }>(
      `
        SELECT pg_class.relname AS tablename
        FROM pg_class
        JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
        WHERE pg_namespace.nspname = 'public'
          AND pg_class.relkind = 'r'
          AND pg_class.relname <> '_prisma_migrations'
          AND pg_class.relrowsecurity = false
        ORDER BY pg_class.relname
      `,
    );

    expect(result.rows).toEqual([]);
  });

  it("defines no RLS policies on public tables", async () => {
    const result = await client.query<{ tablename: string; policyname: string }>(
      `
        SELECT tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
        ORDER BY tablename, policyname
      `,
    );

    expect(result.rows).toEqual([]);
  });
});
