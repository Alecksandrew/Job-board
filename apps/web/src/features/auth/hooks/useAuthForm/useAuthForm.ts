"use client";

import { useCallback, useState } from "react";
import {
  sanitizeRedirectPath,
  validateLoginCredentials,
  validateRegisterCredentials,
} from "../../schemas";
import { authService, type AuthService } from "../../services/authService/authService";
import type { AuthErrorCode, AuthFieldErrors, AuthFieldName, AuthMode } from "../../types";

export interface UseAuthFormOptions {
  mode: AuthMode;
  service?: AuthService;
  redirectTo?: string;
  initialValues?: Partial<Record<AuthFieldName, string>>;
  initialError?: AuthErrorCode | null;
  onSuccess?: () => void;
}

export function useAuthForm({
  mode,
  service = authService,
  redirectTo = "/",
  initialValues,
  initialError = null,
  onSuccess,
}: UseAuthFormOptions) {
  const [fullName, setFullName] = useState(initialValues?.fullName ?? "");
  const [email, setEmail] = useState(initialValues?.email ?? "");
  const [password, setPassword] = useState(initialValues?.password ?? "");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [formError, setFormError] = useState<AuthErrorCode | null>(initialError);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const setFieldValue = useCallback((field: AuthFieldName, value: string) => {
    if (field === "fullName") setFullName(value);
    if (field === "email") setEmail(value);
    if (field === "password") setPassword(value);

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

    if (mode === "login") {
      const validation = validateLoginCredentials({ email, password });
      if (!validation.success) {
        setFieldErrors(validation.errors);
        return;
      }

      setFieldErrors({});
      setIsSubmitting(true);
      try {
        const result = await service.signInWithEmail(validation.data);
        if (!result.ok) {
          setFormError(result.errorCode);
          return;
        }

        onSuccess?.();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const validation = validateRegisterCredentials({ fullName, email, password });
    if (!validation.success) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const result = await service.signUpWithEmail({
        ...validation.data,
        emailRedirectTo: getCallbackUrl(),
      });

      if (!result.ok) {
        setFormError(result.errorCode);
        return;
      }

      if (result.requiresEmailConfirmation) {
        setConfirmationEmail(validation.data.email);
        return;
      }

      onSuccess?.();
    } finally {
      setIsSubmitting(false);
    }
  }, [email, fullName, getCallbackUrl, mode, onSuccess, password, service]);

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
    values: { fullName, email, password },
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
