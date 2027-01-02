import { z } from "zod";
import type {
  AuthFieldErrors,
  AuthFieldName,
  AuthValidationErrorCode,
  LoginCredentials,
  RegisterCredentials,
} from "./types";

const AUTH_FIELDS = new Set<AuthFieldName>(["fullName", "email", "password"]);
const AUTH_VALIDATION_CODES = new Set<AuthValidationErrorCode>([
  "fullNameRequired",
  "fullNameTooShort",
  "emailRequired",
  "emailInvalid",
  "passwordRequired",
  "passwordMinLength",
]);

function isAuthFieldName(value: unknown): value is AuthFieldName {
  return typeof value === "string" && AUTH_FIELDS.has(value as AuthFieldName);
}

function isAuthValidationErrorCode(value: string): value is AuthValidationErrorCode {
  return AUTH_VALIDATION_CODES.has(value as AuthValidationErrorCode);
}

const emailFieldSchema = z.string().trim().min(1, "emailRequired").pipe(z.email("emailInvalid"));

const loginSchema = z.object({
  email: emailFieldSchema,
  password: z.string().min(1, "passwordRequired"),
});

const registerSchema = z.object({
  fullName: z.string().trim().min(1, "fullNameRequired").min(2, "fullNameTooShort"),
  email: emailFieldSchema,
  password: z.string().min(1, "passwordRequired").min(8, "passwordMinLength"),
});

export type ValidationResult<T> =
  { success: true; data: T } | { success: false; errors: AuthFieldErrors };

function extractFieldErrors(error: z.ZodError): AuthFieldErrors {
  const fieldErrors: AuthFieldErrors = {};

  for (const issue of error.issues) {
    const field = issue.path[0];
    if (isAuthFieldName(field) && !fieldErrors[field] && isAuthValidationErrorCode(issue.message)) {
      fieldErrors[field] = issue.message;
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
