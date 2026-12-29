import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

interface AuthLayoutProps {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

export default async function AuthLayout({ children, params }: AuthLayoutProps) {
  const { locale } = await params;

  const tBrand = await getTranslations({ locale, namespace: "Brand" });
  const tAuth = await getTranslations({ locale, namespace: "Auth" });

  return (
    <div className="flex min-h-dvh w-full flex-col justify-between bg-canvas text-fg">
      <header className="h-header w-full shrink-0 border-b border-border bg-surface dark:bg-canvas">
        <div className="container-layout flex h-full items-center justify-between">
          <Link
            href="/"
            aria-label={tAuth("header.homeAriaLabel")}
            className="inline-flex items-center gap-2.5 focus-visible:focus-ring"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-[30px] shrink-0 bg-border-strong p-px chamfer-sm"
            >
              <span className="flex size-full items-center justify-center bg-surface font-display text-sm leading-4 font-bold text-accent chamfer-sm dark:bg-canvas">
                {tBrand("monogram")}
              </span>
            </span>
            <span className="inline-flex items-baseline font-display text-[20px] leading-6 font-bold tracking-heading-lg">
              <span className="text-fg">{tBrand("name")}</span>
              <span className="text-accent">.</span>
            </span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-2 text-fg-secondary transition-colors type-label hover:text-fg focus-visible:focus-ring"
          >
            <img
              src="/icons/auth/arrow-left-light.svg"
              alt=""
              aria-hidden="true"
              width={15}
              height={15}
              className="shrink-0 dark:hidden"
            />
            <img
              src="/icons/auth/arrow-left-dark.svg"
              alt=""
              aria-hidden="true"
              width={15}
              height={15}
              className="hidden shrink-0 dark:block"
            />
            <span>{tAuth("header.backToJobs")}</span>
          </Link>
        </div>
      </header>

      <main className="flex w-full flex-1 flex-col items-center justify-center gap-[22px] px-5 py-10">
        {children}
      </main>
    </div>
  );
}
