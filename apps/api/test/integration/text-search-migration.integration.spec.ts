import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const connectionString = process.env.DATABASE_URL_TEST;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL_TEST must be defined to run integration tests (see apps/api/.env.example).",
  );
}

const EXPECTED_INDEXES = [
  { name: "jobs_title_trgm_idx", column: "title" },
  { name: "jobs_company_trgm_idx", column: "company" },
  { name: "jobs_description_trgm_idx", column: "description" },
] as const;

describe("text search migration (unaccent + pg_trgm)", () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  beforeEach(async () => {
    await client.query("BEGIN");
  });

  afterEach(async () => {
    await client.query("ROLLBACK");
  });

  it("installs unaccent and pg_trgm extensions in the extensions schema", async () => {
    const result = await client.query<{ extname: string; schema_name: string }>(
      `
        SELECT
          pg_extension.extname,
          pg_namespace.nspname AS schema_name
        FROM pg_extension
        JOIN pg_namespace ON pg_namespace.oid = pg_extension.extnamespace
        WHERE pg_extension.extname = ANY($1::text[])
        ORDER BY pg_extension.extname
      `,
      [["pg_trgm", "unaccent"]],
    );

    expect(result.rows).toEqual([
      { extname: "pg_trgm", schema_name: "extensions" },
      { extname: "unaccent", schema_name: "extensions" },
    ]);
  });

  it("creates public.f_unaccent(text) as an immutable, parallel-safe, strict, security-invoker function with an empty search_path", async () => {
    const result = await client.query<{
      provolatile: string;
      proparallel: string;
      proisstrict: boolean;
      prosecdef: boolean;
      proconfig: string[] | null;
      return_type: string;
    }>(
      `
        SELECT
          pg_proc.provolatile,
          pg_proc.proparallel,
          pg_proc.proisstrict,
          pg_proc.prosecdef,
          pg_proc.proconfig,
          pg_catalog.format_type(pg_proc.prorettype, NULL) AS return_type
        FROM pg_proc
        JOIN pg_namespace ON pg_namespace.oid = pg_proc.pronamespace
        WHERE pg_namespace.nspname = 'public'
          AND pg_proc.proname = 'f_unaccent'
          AND pg_proc.pronargs = 1
          AND pg_catalog.format_type(pg_proc.proargtypes[0], NULL) = 'text'
      `,
    );

    expect(result.rows).toHaveLength(1);
    const functionMetadata = result.rows[0]!;
    expect(functionMetadata.return_type).toBe("text");
    expect(functionMetadata.provolatile).toBe("i");
    expect(functionMetadata.proparallel).toBe("s");
    expect(functionMetadata.proisstrict).toBe(true);
    expect(functionMetadata.prosecdef).toBe(false);
    expect(functionMetadata.proconfig).toContain('search_path=""');
  });

  it("strips Portuguese accents with public.f_unaccent", async () => {
    const result = await client.query<{ normalized: string }>(
      "SELECT public.f_unaccent($1) AS normalized",
      ["Estágio em Ciência da Computação — São Paulo, Conceição"],
    );

    expect(result.rows[0]?.normalized).toBe(
      "Estagio em Ciencia da Computacao - Sao Paulo, Conceicao",
    );
  });

  it.each(EXPECTED_INDEXES)(
    "creates GIN trigram index $name on jobs($column) using f_unaccent(lower(...))",
    async ({ name, column }) => {
      const result = await client.query<{ indexdef: string }>(
        `
          SELECT indexdef
          FROM pg_indexes
          WHERE schemaname = 'public'
            AND tablename = 'jobs'
            AND indexname = $1
        `,
        [name],
      );

      expect(result.rows).toHaveLength(1);
      const indexDef = result.rows[0]!.indexdef.toLowerCase();
      expect(indexDef).toContain("using gin");
      expect(indexDef).toContain("gin_trgm_ops");
      expect(indexDef).toContain(`f_unaccent(lower(${column}))`);
    },
  );

  it("matches jobs ignoring accents and letter case in title, company, and description", async () => {
    const sourceId = randomUUID();
    const jobId = randomUUID();

    await client.query(
      `
        INSERT INTO public.sources (id, slug, name)
        VALUES ($1, $2, $3)
      `,
      [sourceId, `test-source-${sourceId}`, "Fonte Teste"],
    );

    await client.query(
      `
        INSERT INTO public.jobs (id, source_id, external_id, dedup_signature, title, company, url, description)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [
        jobId,
        sourceId,
        `ext-${jobId}`,
        `sig-${jobId}`,
        "Desenvolvedor Sênior de Integrações",
        "Conceição Soluções Tecnológicas",
        "https://example.com/jobs/1",
        "Atuação híbrida em São Paulo com foco em automação e análise de dados.",
      ],
    );

    const byTitle = await client.query<{ id: string }>(
      `
        SELECT id
        FROM public.jobs
        WHERE f_unaccent(lower(title)) LIKE '%' || f_unaccent(lower($1)) || '%'
      `,
      ["senior de integracoes"],
    );
    expect(byTitle.rows.map((row) => row.id)).toContain(jobId);

    const byCompany = await client.query<{ id: string }>(
      `
        SELECT id
        FROM public.jobs
        WHERE f_unaccent(lower(company)) LIKE '%' || f_unaccent(lower($1)) || '%'
      `,
      ["CONCEICAO SOLUCOES"],
    );
    expect(byCompany.rows.map((row) => row.id)).toContain(jobId);

    const byDescription = await client.query<{ id: string }>(
      `
        SELECT id
        FROM public.jobs
        WHERE f_unaccent(lower(description)) LIKE '%' || f_unaccent(lower($1)) || '%'
      `,
      ["atuacao hibrida em sao paulo"],
    );
    expect(byDescription.rows.map((row) => row.id)).toContain(jobId);
  });

  it.each(EXPECTED_INDEXES)(
    "uses GIN index $name for f_unaccent(lower($column)) LIKE queries when sequential scan is disabled",
    async ({ name, column }) => {
      await client.query("SET LOCAL enable_seqscan = off");

      const result = await client.query<{ "QUERY PLAN": string }>(
        `
          EXPLAIN (FORMAT TEXT)
          SELECT id
          FROM public.jobs
          WHERE f_unaccent(lower(${column})) LIKE '%' || f_unaccent(lower('sao paulo')) || '%'
        `,
      );

      const plan = result.rows.map((row) => row["QUERY PLAN"]).join("\n");
      expect(plan).toContain(name);
    },
  );
});
