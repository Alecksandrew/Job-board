"use client";

import { Field } from "@base-ui/react/field";
import { Link } from "@/i18n/navigation";
import { ThemedIcon } from "@/shared/components/ThemedIcon/ThemedIcon";
import { cn } from "@/shared/utils/cn/cn";

const FIELD_LABEL_CLASS = "text-[13px] leading-[18px] font-medium text-fg";
const FIELD_ERROR_CLASS = "text-xs leading-4 text-error";
const TEXT_INPUT_BASE_CLASS =
  "h-control w-full border bg-surface px-[14px] text-[13px] leading-[18px] text-fg transition-colors placeholder:text-fg-muted focus:border-accent focus:outline-none dark:bg-canvas";

export interface AuthTextFieldProps {
  name: string;
  label: string;
  type: "text" | "email";
  autoComplete: string;
  placeholder: string;
  value: string;
  disabled: boolean;
  errorMessage?: string;
  onChange: (value: string) => void;
}

export function AuthTextField({
  name,
  label,
  type,
  autoComplete,
  placeholder,
  value,
  disabled,
  errorMessage,
  onChange,
}: AuthTextFieldProps) {
  const isInvalid = Boolean(errorMessage);

  return (
    <Field.Root name={name} invalid={isInvalid} className="flex flex-col gap-[7px]">
      <Field.Label className={FIELD_LABEL_CLASS}>{label}</Field.Label>
      <Field.Control
        type={type}
        autoComplete={autoComplete}
        required
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-invalid={isInvalid}
        className={cn(
          TEXT_INPUT_BASE_CLASS,
          isInvalid ? "border-status-error" : "border-border-strong",
        )}
      />
      {errorMessage ? (
        <Field.Error match className={FIELD_ERROR_CLASS}>
          {errorMessage}
        </Field.Error>
      ) : null}
    </Field.Root>
  );
}

export interface PasswordFieldProps {
  label: string;
  placeholder: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  disabled: boolean;
  isPasswordVisible: boolean;
  toggleAriaLabel: string;
  forgotPasswordLabel?: string;
  helperText?: string;
  errorMessage?: string;
  onChange: (value: string) => void;
  onToggleVisibility: () => void;
}

export function PasswordField({
  label,
  placeholder,
  autoComplete,
  value,
  disabled,
  isPasswordVisible,
  toggleAriaLabel,
  forgotPasswordLabel,
  helperText,
  errorMessage,
  onChange,
  onToggleVisibility,
}: PasswordFieldProps) {
  const isInvalid = Boolean(errorMessage);

  return (
    <Field.Root name="password" invalid={isInvalid} className="flex flex-col gap-[7px]">
      <div className="flex items-center justify-between gap-2">
        <Field.Label className={FIELD_LABEL_CLASS}>{label}</Field.Label>
        {forgotPasswordLabel ? (
          <Link
            href="/forgot-password"
            className="text-xs leading-4 font-medium text-accent transition-colors hover:text-action-hover focus-visible:focus-ring"
          >
            {forgotPasswordLabel}
          </Link>
        ) : null}
      </div>

      <div
        className={cn(
          "flex h-control w-full items-center border bg-surface transition-colors focus-within:border-accent dark:bg-canvas",
          isInvalid ? "border-status-error" : "border-border-strong",
        )}
      >
        <Field.Control
          type={isPasswordVisible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-invalid={isInvalid}
          className="h-full flex-1 bg-transparent pl-[14px] pr-2 text-[13px] leading-[18px] text-fg placeholder:text-fg-muted focus:outline-none"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={onToggleVisibility}
          aria-label={toggleAriaLabel}
          aria-pressed={isPasswordVisible}
          className="mr-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center text-fg-muted transition-opacity hover:opacity-80 focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ThemedIcon
            lightSrc="/icons/auth/eye-light.svg"
            darkSrc="/icons/auth/eye-dark.svg"
            width={16}
            height={16}
          />
        </button>
      </div>

      {helperText ? (
        <Field.Description className="font-mono text-[11px] leading-[15px] text-fg-muted">
          {helperText}
        </Field.Description>
      ) : null}

      {errorMessage ? (
        <Field.Error match className={FIELD_ERROR_CLASS}>
          {errorMessage}
        </Field.Error>
      ) : null}
    </Field.Root>
  );
}
