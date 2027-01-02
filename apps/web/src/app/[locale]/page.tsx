import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { isSupabaseConfigured } from "@/shared/api/supabase/config";
import { ApiHealthStatus } from "@/shared/components/ApiHealthStatus/ApiHealthStatus";
import { publicEnv } from "@/shared/config/env";

interface HomePageProps {
  params: Promise<{ locale: string }>;
}

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  const tBrand = await getTranslations({ locale, namespace: "Brand" });
  const tHome = await getTranslations({ locale, namespace: "Home" });
  const supabaseConfigured = isSupabaseConfigured();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <div className="border border-border bg-surface p-8">
        <span className="inline-flex items-center border border-accent-soft-stroke bg-accent-soft px-2 py-0.5 type-tag text-accent-text">
          {tHome("statusBadge")}
        </span>

        <h1 className="mt-4 type-display text-fg">{tBrand("name")}</h1>
        <p className="mt-2 type-body-sm text-fg-secondary">{tHome("subtitle")}</p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex h-10 items-center bg-accent px-4 text-on-accent type-action hover:bg-action-hover focus-visible:focus-ring"
          >
            {tHome("actions.signIn")}
          </Link>
          <Link
            href="/register"
            className="inline-flex h-10 items-center border border-border-strong bg-subtle px-4 text-fg type-label hover:bg-surface-active focus-visible:focus-ring"
          >
            {tHome("actions.createAccount")}
          </Link>
        </div>

        <dl className="mt-6 grid gap-3 border border-border bg-subtle p-4 type-body-sm sm:grid-cols-2">
          <div>
            <dt className="text-fg-muted">{tHome("diagnostics.apiUrl")}</dt>
            <dd className="mt-1 font-mono text-fg">{publicEnv.apiUrl}</dd>
          </div>
          <div>
            <dt className="text-fg-muted">{tHome("diagnostics.apiHealth")}</dt>
            <dd className="mt-1">
              <ApiHealthStatus />
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">{tHome("diagnostics.supabase")}</dt>
            <dd className="mt-1 font-mono text-fg">
              {supabaseConfigured ? tHome("diagnostics.configured") : tHome("diagnostics.pending")}
            </dd>
          </div>
        </dl>
      </div>
    </main>
  );
}
