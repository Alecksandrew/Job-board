"use client";

import { Field } from "@base-ui/react/field";
import { Separator } from "@base-ui/react/separator";
import { useTranslations } from "next-intl";
import type { FormEvent } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { Button } from "@/shared/components/Button/Button";
import { useAuthForm } from "../../hooks/useAuthForm/useAuthForm";
import type { AuthService } from "../../services/authService/authService";
import type { AuthErrorCode, AuthFieldName, AuthMode } from "../../types";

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
            {isRegister ? t("register.title") : t("login.title")}
          </h1>
          <p className="type-body-sm text-fg-secondary">
            {isRegister ? t("register.subtitle") : t("login.subtitle")}
          </p>
        </div>

        {confirmationEmail ? (
          <div
            role="status"
            className="flex flex-col gap-1.5 border border-status-success-stroke bg-status-success-soft p-4"
          >
            <p className="type-label text-status-success">
              {t("register.confirmationSentTitle")}
            </p>
            <p className="text-xs leading-5 text-fg-secondary">
              {t("register.confirmationSentDescription", { email: confirmationEmail })}
            </p>
          </div>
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
              <span>
                {isGoogleLoading ? t("oauth.loading") : t("oauth.continueWithGoogle")}
              </span>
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
                  <Field.Root
                    name="fullName"
                    invalid={Boolean(fieldErrors.fullName)}
                    className="flex flex-col gap-[7px]"
                  >
                    <Field.Label className="text-[13px] leading-[18px] font-medium text-fg">
                      {t("fields.fullName.label")}
                    </Field.Label>
                    <Field.Control
                      type="text"
                      autoComplete="name"
                      required
                      disabled={isBusy}
                      value={values.fullName}
                      onChange={(event) => setFieldValue("fullName", event.target.value)}
                      placeholder={t("fields.fullName.placeholder")}
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      className={cn(
                        "h-control w-full border bg-surface px-[14px] text-[13px] leading-[18px] text-fg transition-colors placeholder:text-fg-muted focus:border-accent focus:outline-none dark:bg-canvas",
                        fieldErrors.fullName ? "border-status-error" : "border-border-strong",
                      )}
                    />
                    {fieldErrors.fullName ? (
                      <Field.Error match className="text-xs leading-4 text-error">
                        {t(`validation.${fieldErrors.fullName}`)}
                      </Field.Error>
                    ) : null}
                  </Field.Root>
                ) : null}

                <Field.Root
                  name="email"
                  invalid={Boolean(fieldErrors.email)}
                  className="flex flex-col gap-[7px]"
                >
                  <Field.Label className="text-[13px] leading-[18px] font-medium text-fg">
                    {t("fields.email.label")}
                  </Field.Label>
                  <Field.Control
                    type="email"
                    autoComplete="email"
                    required
                    disabled={isBusy}
                    value={values.email}
                    onChange={(event) => setFieldValue("email", event.target.value)}
                    placeholder={t("fields.email.placeholder")}
                    aria-invalid={Boolean(fieldErrors.email)}
                    className={cn(
                      "h-control w-full border bg-surface px-[14px] text-[13px] leading-[18px] text-fg transition-colors placeholder:text-fg-muted focus:border-accent focus:outline-none dark:bg-canvas",
                      fieldErrors.email ? "border-status-error" : "border-border-strong",
                    )}
                  />
                  {fieldErrors.email ? (
                    <Field.Error match className="text-xs leading-4 text-error">
                      {t(`validation.${fieldErrors.email}`)}
                    </Field.Error>
                  ) : null}
                </Field.Root>

                <Field.Root
                  name="password"
                  invalid={Boolean(fieldErrors.password)}
                  className="flex flex-col gap-[7px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Field.Label className="text-[13px] leading-[18px] font-medium text-fg">
                      {t("fields.password.label")}
                    </Field.Label>
                    {!isRegister ? (
                      <Link
                        href="/forgot-password"
                        className="text-xs leading-4 font-medium text-accent transition-colors hover:text-action-hover focus-visible:focus-ring"
                      >
                        {t("login.forgotPassword")}
                      </Link>
                    ) : null}
                  </div>

                  <div
                    className={cn(
                      "flex h-control w-full items-center border bg-surface transition-colors focus-within:border-accent dark:bg-canvas",
                      fieldErrors.password ? "border-status-error" : "border-border-strong",
                    )}
                  >
                    <Field.Control
                      type={showPassword ? "text" : "password"}
                      autoComplete={isRegister ? "new-password" : "current-password"}
                      required
                      disabled={isBusy}
                      value={values.password}
                      onChange={(event) => setFieldValue("password", event.target.value)}
                      placeholder={
                        isRegister
                          ? t("fields.password.registerPlaceholder")
                          : t("fields.password.loginPlaceholder")
                      }
                      aria-invalid={Boolean(fieldErrors.password)}
                      className="h-full flex-1 bg-transparent pl-[14px] pr-2 text-[13px] leading-[18px] text-fg placeholder:text-fg-muted focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={togglePasswordVisibility}
                      aria-label={
                        showPassword
                          ? t("fields.password.hidePassword")
                          : t("fields.password.showPassword")
                      }
                      aria-pressed={showPassword}
                      className="mr-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center text-fg-muted transition-opacity hover:opacity-80 focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <img
                        src="/icons/auth/eye-light.svg"
                        alt=""
                        aria-hidden="true"
                        width={16}
                        height={16}
                        className="shrink-0 dark:hidden"
                      />
                      <img
                        src="/icons/auth/eye-dark.svg"
                        alt=""
                        aria-hidden="true"
                        width={16}
                        height={16}
                        className="hidden shrink-0 dark:block"
                      />
                    </button>
                  </div>

                  {isRegister ? (
                    <Field.Description className="font-mono text-[11px] leading-[15px] text-fg-muted">
                      {t("fields.password.helper")}
                    </Field.Description>
                  ) : null}

                  {fieldErrors.password ? (
                    <Field.Error match className="text-xs leading-4 text-error">
                      {t(`validation.${fieldErrors.password}`)}
                    </Field.Error>
                  ) : null}
                </Field.Root>
              </div>

              <Button type="submit" variant="primary" disabled={isBusy}>
                <span>
                  {isSubmitting
                    ? isRegister
                      ? t("register.submitting")
                      : t("login.submitting")
                    : isRegister
                      ? t("register.submit")
                      : t("login.submit")}
                </span>
                <img
                  src="/icons/auth/arrow-right-light.svg"
                  alt=""
                  aria-hidden="true"
                  width={15}
                  height={15}
                  className="shrink-0 dark:hidden"
                />
                <img
                  src="/icons/auth/arrow-right-dark.svg"
                  alt=""
                  aria-hidden="true"
                  width={15}
                  height={15}
                  className="hidden shrink-0 dark:block"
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
