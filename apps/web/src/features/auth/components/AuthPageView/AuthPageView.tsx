"use client";

import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import type { AuthService } from "../../services/authService/authService";
import type { AuthErrorCode, AuthFieldName, AuthMode } from "../../types";
import { sanitizeRedirectPath } from "../../utils/sanitizeRedirectPath/sanitizeRedirectPath";
import { AuthCard } from "../AuthCard/AuthCard";

export interface AuthPageViewProps {
  mode: AuthMode;
  redirectTo?: string;
  initialError?: AuthErrorCode | null;
  initialValues?: Partial<Record<AuthFieldName, string>>;
  service?: AuthService;
  onSuccess?: () => void;
}

export function AuthPageView({
  mode,
  redirectTo = "/",
  initialError = null,
  initialValues,
  service,
  onSuccess,
}: AuthPageViewProps) {
  const t = useTranslations("Auth");
  const router = useRouter();
  const isRegister = mode === "register";
  const safeRedirectTo = sanitizeRedirectPath(redirectTo);

  function handleSuccess() {
    if (onSuccess) {
      onSuccess();
      return;
    }

    router.push(safeRedirectTo);
    router.refresh();
  }

  return (
    <>
      <AuthCard
        mode={mode}
        redirectTo={safeRedirectTo}
        initialError={initialError}
        initialValues={initialValues}
        service={service}
        onSuccess={handleSuccess}
      />

      <p className="flex items-center gap-1.5 text-[13px] leading-[18px]">
        <span className="text-fg-secondary">
          {isRegister ? t("register.switchPrompt") : t("login.switchPrompt")}
        </span>
        <Link
          href={isRegister ? "/login" : "/register"}
          className="font-semibold text-accent transition-colors hover:text-action-hover focus-visible:focus-ring"
        >
          {isRegister ? t("register.switchAction") : t("login.switchAction")}
        </Link>
      </p>
    </>
  );
}
