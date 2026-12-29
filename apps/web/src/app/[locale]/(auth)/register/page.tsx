import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthPageView, sanitizeRedirectPath } from "@/features/auth";
import { getCurrentAuthClaims } from "@/features/auth/server";
import { redirect } from "@/i18n/navigation";

interface RegisterPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}

export async function generateMetadata({ params }: RegisterPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Auth.register" });

  return {
    title: t("metaTitle"),
    description: t("metaDescription"),
  };
}

export default async function RegisterPage({ params, searchParams }: RegisterPageProps) {
  const { locale } = await params;

  const query = await searchParams;
  const redirectTo = sanitizeRedirectPath(query.next);

  const claims = await getCurrentAuthClaims();
  if (claims) {
    redirect({ href: redirectTo, locale });
  }

  return <AuthPageView mode="register" redirectTo={redirectTo} />;
}
