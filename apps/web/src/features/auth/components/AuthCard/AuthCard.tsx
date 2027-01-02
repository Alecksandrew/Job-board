"use client";

import { Separator } from "@base-ui/react/separator";
import { useTranslations } from "next-intl";
import type { FormEvent } from "react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/shared/components/Button/Button";
import { ThemedIcon } from "@/shared/components/ThemedIcon/ThemedIcon";
import { cn } from "@/shared/utils/cn/cn";
import { useAuthForm } from "../../hooks/useAuthForm/useAuthForm";
import type { AuthService } from "../../services/authService/authService";
import type { AuthErrorCode, AuthFieldName, AuthMode } from "../../types";
import { AuthTextField, PasswordField } from "./AuthFormFields";
import { ConfirmationNotice } from "./ConfirmationNotice";

export interface AuthCardProps {
  mode: AuthMode;
  redirectTo?: string;
  service?: AuthService;
  initialValues?: Partial<Record<AuthFieldName, string>>;
  initialError?: AuthErrorCode | null;
  onSuccess?: () => void;
}

export function AuthCard({
  mode,
  redirectTo,
  service,
  initialValues,
  initialError,
  onSuccess,
}: AuthCardProps) {
  const t = useTranslations("Auth");
  const isRegister = mode === "register";

  const {
    values,
    fieldErrors,
    formError,
    showPassword,
    isSubmitting,
    isGoogleLoading,
    confirmationEmail,
    setFieldValue,
    togglePasswordVisibility,
    handleSubmit,
    handleGoogleAuth,
  } = useAuthForm({
    mode,
    redirectTo,
    service,
    initialValues,
    initialError,
    onSuccess,
  });

  const isBusy = isSubmitting || isGoogleLoading;
  const submitLabelKey = isSubmitting ? `${mode}.submitting` : `${mode}.submit`;

  function onFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleSubmit();
  }

  return (
    <section
      aria-labelledby="auth-card-title"
      className={cn(
        "w-full bg-border p-px chamfer-lg",
        isRegister ? "max-w-[464px]" : "max-w-[448px]",
      )}
    >
      <div className="flex flex-col gap-[22px] bg-surface p-6 chamfer-lg sm:p-[38px]">
        <div className="flex flex-col gap-2">
          <h1
            id="auth-card-title"
            className="font-display text-[28px] leading-[34px] font-bold tracking-display text-fg"
          >
            {t(`${mode}.title`)}
          </h1>
          <p className="type-body-sm text-fg-secondary">{t(`${mode}.subtitle`)}</p>
        </div>

        {confirmationEmail ? (
          <ConfirmationNotice
            title={t("register.confirmationSentTitle")}
            description={t("register.confirmationSentDescription", { email: confirmationEmail })}
          />
        ) : (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={isBusy}
              onClick={() => void handleGoogleAuth()}
            >
              <img
                src="/icons/auth/google.svg"
                alt=""
                aria-hidden="true"
                width={18}
                height={18}
                className="shrink-0"
              />
              <span>{isGoogleLoading ? t("oauth.loading") : t("oauth.continueWithGoogle")}</span>
            </Button>

            <div className="flex w-full items-center gap-3">
              <Separator className="h-px flex-1 bg-border" />
              <span className="font-mono text-[11px] leading-[14px] text-fg-muted">
                {t("divider")}
              </span>
              <Separator className="h-px flex-1 bg-border" />
            </div>

            {formError ? (
              <div
                role="alert"
                className="border border-status-error-stroke bg-status-error-soft px-3.5 py-2.5 text-xs leading-4 text-error"
              >
                {t(`errors.${formError}`)}
              </div>
            ) : null}

            <form noValidate onSubmit={onFormSubmit} className="flex flex-col gap-[22px]">
              <div className="flex flex-col gap-4">
                {isRegister ? (
                  <AuthTextField
                    name="fullName"
                    label={t("fields.fullName.label")}
                    type="text"
                    autoComplete="name"
                    placeholder={t("fields.fullName.placeholder")}
                    value={values.fullName}
                    disabled={isBusy}
                    errorMessage={
                      fieldErrors.fullName ? t(`validation.${fieldErrors.fullName}`) : undefined
                    }
                    onChange={(value) => setFieldValue("fullName", value)}
                  />
                ) : null}

                <AuthTextField
                  name="email"
                  label={t("fields.email.label")}
                  type="email"
                  autoComplete="email"
                  placeholder={t("fields.email.placeholder")}
                  value={values.email}
                  disabled={isBusy}
                  errorMessage={
                    fieldErrors.email ? t(`validation.${fieldErrors.email}`) : undefined
                  }
                  onChange={(value) => setFieldValue("email", value)}
                />

                <PasswordField
                  label={t("fields.password.label")}
                  placeholder={
                    isRegister
                      ? t("fields.password.registerPlaceholder")
                      : t("fields.password.loginPlaceholder")
                  }
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  value={values.password}
                  disabled={isBusy}
                  isPasswordVisible={showPassword}
                  toggleAriaLabel={
                    showPassword
                      ? t("fields.password.hidePassword")
                      : t("fields.password.showPassword")
                  }
                  forgotPasswordLabel={!isRegister ? t("login.forgotPassword") : undefined}
                  helperText={isRegister ? t("fields.password.helper") : undefined}
                  errorMessage={
                    fieldErrors.password ? t(`validation.${fieldErrors.password}`) : undefined
                  }
                  onChange={(value) => setFieldValue("password", value)}
                  onToggleVisibility={togglePasswordVisibility}
                />
              </div>

              <Button type="submit" variant="primary" disabled={isBusy}>
                <span>{t(submitLabelKey)}</span>
                <ThemedIcon
                  lightSrc="/icons/auth/arrow-right-light.svg"
                  darkSrc="/icons/auth/arrow-right-dark.svg"
                  width={15}
                  height={15}
                />
              </Button>
            </form>

            {isRegister ? (
              <p className="text-center text-xs leading-[17px] text-fg-muted">
                {t.rich("register.termsNotice", {
                  terms: (chunks) => (
                    <Link
                      href="/terms"
                      className="underline decoration-border-strong underline-offset-2 transition-colors hover:text-fg focus-visible:focus-ring"
                    >
                      {chunks}
                    </Link>
                  ),
                  privacy: (chunks) => (
                    <Link
                      href="/privacy"
                      className="underline decoration-border-strong underline-offset-2 transition-colors hover:text-fg focus-visible:focus-ring"
                    >
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
