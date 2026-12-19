import { ApiHealthStatus } from "@/components/api-health-status";
import { publicEnv } from "@/lib/env";

export default function HomePage() {
  const isSupabaseConfigured = Boolean(publicEnv.supabaseUrl && publicEnv.supabaseAnonKey);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-xl">
        <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          Frontend ativo · Porta 3000
        </span>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-white">Job Board</h1>
        <p className="mt-2 text-sm text-slate-400">
          Página inicial provisória do aplicativo Next.js com Tailwind CSS.
        </p>

        <dl className="mt-6 grid gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">API URL</dt>
            <dd className="mt-1 font-mono text-slate-200">{publicEnv.apiUrl}</dd>
          </div>
          <div>
            <dt className="text-slate-400">API Health</dt>
            <dd className="mt-1">
              <ApiHealthStatus />
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Supabase</dt>
            <dd className="mt-1 font-mono text-slate-200">
              {isSupabaseConfigured ? "Configurado" : "Pendente"}
            </dd>
          </div>
        </dl>
      </div>
    </main>
  );
}
