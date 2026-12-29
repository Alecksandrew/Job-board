import { z } from "zod";
import type {
  AuthFieldErrors,
  AuthValidationErrorCode,
  LoginCredentials,
  RegisterCredentials,
} from "./types";

const emailFieldSchema = z
  .string()
  .trim()
  .min(1, "emailRequired")
  .email("emailInvalid");

const loginSchema = z.object({
  email: emailFieldSchema,
  password: z.string().min(1, "passwordRequired"),
});

const registerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(1, "fullNameRequired")
    .min(2, "fullNameTooShort"),
  email: emailFieldSchema,
  password: z
    .string()
    .min(1, "passwordRequired")
    .min(8, "passwordMinLength"),
});

export type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; errors: AuthFieldErrors };

function extractFieldErrors(error: z.ZodError): AuthFieldErrors {
  const fieldErrors: AuthFieldErrors = {};

  for (const issue of error.issues) {
    const field = issue.path[0];
    if (
      (field === "fullName" || field === "email" || field === "password") &&
      !fieldErrors[field]
    ) {
      fieldErrors[field] = issue.message as AuthValidationErrorCode;
    }
  }

  return fieldErrors;
}

export function validateLoginCredentials(
  input: LoginCredentials,
): ValidationResult<LoginCredentials> {
  const parsed = loginSchema.safeParse(input);
  if (parsed.success) {
    return { success: true, data: parsed.data };
  }

  return { success: false, errors: extractFieldErrors(parsed.error) };
}

export function validateRegisterCredentials(
  input: Omit<RegisterCredentials, "emailRedirectTo">,
): ValidationResult<Omit<RegisterCredentials, "emailRedirectTo">> {
  const parsed = registerSchema.safeParse(input);
  if (parsed.success) {
    return { success: true, data: parsed.data };
  }

  return { success: false, errors: extractFieldErrors(parsed.error) };
}

export function sanitizeRedirectPath(nextPath: string | null | undefined): string {
  if (!nextPath) {
    return "/";
  }

  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }

  return trimmed;
}
