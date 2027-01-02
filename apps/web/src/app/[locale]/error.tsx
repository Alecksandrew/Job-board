"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/shared/components/Button/Button";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ reset }: ErrorPageProps) {
  const t = useTranslations("ErrorBoundary");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 py-16 text-center">
      <div role="alert" className="flex w-full flex-col gap-4 border border-border bg-surface p-8">
        <h1 className="type-heading-lg text-fg">{t("title")}</h1>
        <p className="type-body-sm text-fg-secondary">{t("description")}</p>
        <Button type="button" variant="primary" onClick={reset}>
          {t("retry")}
        </Button>
      </div>
    </main>
  );
}
