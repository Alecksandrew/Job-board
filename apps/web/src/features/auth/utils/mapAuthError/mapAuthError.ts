import { SUPABASE_NOT_CONFIGURED_ERROR } from "@/shared/api/supabase/config";
import type { AuthErrorCode } from "../../types";

interface AuthLikeError {
  message?: string;
  code?: string;
  status?: number;
}

const NOT_CONFIGURED_MARKER = SUPABASE_NOT_CONFIGURED_ERROR.toLowerCase();

function isAuthLikeError(error: unknown): error is AuthLikeError {
  return typeof error === "object" && error !== null;
}

export function mapAuthError(error: unknown): AuthErrorCode {
  if (!isAuthLikeError(error)) {
    return "unknown";
  }

  const message = (error.message ?? "").toLowerCase();
  const code = (error.code ?? "").toLowerCase();

  if (message.includes(NOT_CONFIGURED_MARKER)) {
    return "notConfigured";
  }

  if (
    error.status === 429 ||
    code.includes("rate_limit") ||
    message.includes("too many requests")
  ) {
    return "rateLimited";
  }

  if (
    code === "invalid_credentials" ||
    message.includes("invalid login credentials") ||
    message.includes("invalid credentials")
  ) {
    return "invalidCredentials";
  }

  if (code === "email_not_confirmed" || message.includes("email not confirmed")) {
    return "emailNotConfirmed";
  }

  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    message.includes("already registered") ||
    message.includes("already exists")
  ) {
    return "userAlreadyExists";
  }

  return "unknown";
}
