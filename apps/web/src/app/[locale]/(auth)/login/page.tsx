import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthPageView, sanitizeRedirectPath, type AuthErrorCode } from "@/features/auth";
import { redirectIfAuthenticated } from "@/features/auth/server";

interface LoginPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string; error?: string }>;
}

export async function generateMetadata({ params }: LoginPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Auth.login" });

  return {
    title: t("metaTitle"),
    description: t("metaDescription"),
  };
}

export default async function LoginPage({ params, searchParams }: LoginPageProps) {
  const { locale } = await params;
  const query = await searchParams;
  const redirectTo = sanitizeRedirectPath(query.next);

  await redirectIfAuthenticated(locale, redirectTo);

  const initialError: AuthErrorCode | null = query.error === "oauthFailed" ? "oauthFailed" : null;

  return <AuthPageView mode="login" redirectTo={redirectTo} initialError={initialError} />;
}
