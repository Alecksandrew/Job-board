import { ApiHealthStatus } from "@/components/api-health-status";
import { Link } from "@/i18n/navigation";
import { publicEnv } from "@/lib/env";

export default function HomePage() {
  const isSupabaseConfigured = Boolean(publicEnv.supabaseUrl && publicEnv.supabaseAnonKey);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <div className="border border-border bg-surface p-8">
        <span className="inline-flex items-center border border-accent-soft-stroke bg-accent-soft px-2 py-0.5 type-tag text-accent-text">
          Frontend ativo · Porta 3000
        </span>

        <h1 className="mt-4 type-display text-fg">Sync Jobs</h1>
        <p className="mt-2 type-body-sm text-fg-secondary">
          Página inicial provisória do aplicativo Next.js com Tailwind CSS.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex h-10 items-center bg-accent px-4 text-on-accent type-action hover:bg-action-hover focus-visible:focus-ring"
          >
            Entrar
          </Link>
          <Link
            href="/register"
            className="inline-flex h-10 items-center border border-border-strong bg-subtle px-4 text-fg type-label hover:bg-surface-active focus-visible:focus-ring"
          >
            Criar conta
          </Link>
        </div>

        <dl className="mt-6 grid gap-3 border border-border bg-subtle p-4 type-body-sm sm:grid-cols-2">
          <div>
            <dt className="text-fg-muted">API URL</dt>
            <dd className="mt-1 font-mono text-fg">{publicEnv.apiUrl}</dd>
          </div>
          <div>
            <dt className="text-fg-muted">API Health</dt>
            <dd className="mt-1">
              <ApiHealthStatus />
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">Supabase</dt>
            <dd className="mt-1 font-mono text-fg">
              {isSupabaseConfigured ? "Configurado" : "Pendente"}
            </dd>
          </div>
        </dl>
      </div>
    </main>
  );
}
