-- Busca textual sem diferenciar acentos nem maiúsculas/minúsculas (unaccent + pg_trgm).
-- O Prisma suporta índices GIN simples, mas não expressa extensões, funções IMMUTABLE
-- nem índices de expressão (como f_unaccent(lower(...))); por isso esta migration é SQL manual.

-- Garante o schema `extensions` (já existe no Supabase; ausente no Postgres local padrão).
CREATE SCHEMA IF NOT EXISTS extensions;

CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- Wrapper IMMUTABLE de unaccent para uso em índices de expressão.
-- Qualifica função e dicionário pelo schema e fixa search_path = '' para manter
-- imutabilidade determinística e evitar alerta de search_path mutável no Supabase.
CREATE OR REPLACE FUNCTION public.f_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
STRICT
SET search_path = ''
AS $func$
  SELECT extensions.unaccent('extensions.unaccent'::pg_catalog.regdictionary, $1);
$func$;

CREATE INDEX IF NOT EXISTS "jobs_title_trgm_idx"
  ON "public"."jobs"
  USING gin (public.f_unaccent(lower("title")) extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "jobs_company_trgm_idx"
  ON "public"."jobs"
  USING gin (public.f_unaccent(lower("company")) extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "jobs_description_trgm_idx"
  ON "public"."jobs"
  USING gin (public.f_unaccent(lower("description")) extensions.gin_trgm_ops);
