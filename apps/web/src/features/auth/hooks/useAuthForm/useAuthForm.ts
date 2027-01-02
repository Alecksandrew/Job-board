"use client";

import { useCallback, useState } from "react";
import { validateLoginCredentials, validateRegisterCredentials } from "../../schemas";
import { authService, type AuthService } from "../../services/authService/authService";
import type {
  AuthActionResult,
  AuthErrorCode,
  AuthFieldErrors,
  AuthFieldName,
  AuthMode,
} from "../../types";
import { sanitizeRedirectPath } from "../../utils/sanitizeRedirectPath/sanitizeRedirectPath";

export interface UseAuthFormOptions {
  mode: AuthMode;
  service?: AuthService;
  redirectTo?: string;
  initialValues?: Partial<Record<AuthFieldName, string>>;
  initialError?: AuthErrorCode | null;
  onSuccess?: () => void;
}

type AuthFieldValues = Record<AuthFieldName, string>;

type PreparedSubmission =
  | { success: false; errors: AuthFieldErrors }
  | { success: true; email: string; execute: () => Promise<AuthActionResult> };

function prepareAuthSubmission(
  mode: AuthMode,
  values: AuthFieldValues,
  service: AuthService,
  callbackUrl: string,
): PreparedSubmission {
  if (mode === "login") {
    const validation = validateLoginCredentials({
      email: values.email,
      password: values.password,
    });
    if (!validation.success) {
      return validation;
    }

    return {
      success: true,
      email: validation.data.email,
      execute: () => service.signInWithEmail(validation.data),
    };
  }

  const validation = validateRegisterCredentials(values);
  if (!validation.success) {
    return validation;
  }

  return {
    success: true,
    email: validation.data.email,
    execute: () =>
      service.signUpWithEmail({
        ...validation.data,
        emailRedirectTo: callbackUrl,
      }),
  };
}

export function useAuthForm({
  mode,
  service = authService,
  redirectTo = "/",
  initialValues,
  initialError = null,
  onSuccess,
}: UseAuthFormOptions) {
  const [values, setValues] = useState<AuthFieldValues>({
    fullName: initialValues?.fullName ?? "",
    email: initialValues?.email ?? "",
    password: initialValues?.password ?? "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [formError, setFormError] = useState<AuthErrorCode | null>(initialError);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const setFieldValue = useCallback((field: AuthFieldName, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setFormError(null);
  }, []);

  const togglePasswordVisibility = useCallback(() => {
    setShowPassword((prev) => !prev);
  }, []);

  const getCallbackUrl = useCallback(() => {
    const safeNext = sanitizeRedirectPath(redirectTo);
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
  }, [redirectTo]);

  const handleSubmit = useCallback(async () => {
    setFormError(null);

    const prepared = prepareAuthSubmission(mode, values, service, getCallbackUrl());
    if (!prepared.success) {
      setFieldErrors(prepared.errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const result = await prepared.execute();
      if (!result.ok) {
        setFormError(result.errorCode);
        return;
      }

      if (result.requiresEmailConfirmation) {
        setConfirmationEmail(prepared.email);
        return;
      }

      onSuccess?.();
    } finally {
      setIsSubmitting(false);
    }
  }, [getCallbackUrl, mode, onSuccess, service, values]);

  const handleGoogleAuth = useCallback(async () => {
    setFormError(null);
    setIsGoogleLoading(true);
    try {
      const result = await service.signInWithGoogle(getCallbackUrl());
      if (!result.ok) {
        setFormError(result.errorCode);
      }
    } finally {
      setIsGoogleLoading(false);
    }
  }, [getCallbackUrl, service]);

  return {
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
  };
}
