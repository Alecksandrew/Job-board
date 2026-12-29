export type AuthMode = "login" | "register";

export type AuthValidationErrorCode =
  | "fullNameRequired"
  | "fullNameTooShort"
  | "emailRequired"
  | "emailInvalid"
  | "passwordRequired"
  | "passwordMinLength";

export type AuthErrorCode =
  | "invalidCredentials"
  | "emailNotConfirmed"
  | "userAlreadyExists"
  | "rateLimited"
  | "oauthFailed"
  | "notConfigured"
  | "unknown";

export type AuthFieldName = "fullName" | "email" | "password";

export type AuthFieldErrors = Partial<Record<AuthFieldName, AuthValidationErrorCode>>;

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterCredentials {
  fullName: string;
  email: string;
  password: string;
  emailRedirectTo?: string;
}

export type AuthActionResult =
  | {
      ok: true;
      requiresEmailConfirmation: boolean;
    }
  | {
      ok: false;
      errorCode: AuthErrorCode;
    };
