import { createSupabaseBrowserClient } from "@/shared/api/supabase/client";
import type {
  AuthActionResult,
  AuthErrorCode,
  LoginCredentials,
  RegisterCredentials,
} from "../../types";
import { mapAuthError } from "../../utils/mapAuthError/mapAuthError";

export interface AuthClientAdapter {
  signInWithPassword: (credentials: {
    email: string;
    password: string;
  }) => Promise<{ data: { session: unknown }; error: unknown }>;
  signUp: (credentials: {
    email: string;
    password: string;
    options?: {
      data?: Record<string, unknown>;
      emailRedirectTo?: string;
    };
  }) => Promise<{ data: { session: unknown; user: unknown }; error: unknown }>;
  signInWithOAuth: (credentials: {
    provider: "google";
    options?: {
      redirectTo?: string;
    };
  }) => Promise<{ data: { url: string | null }; error: unknown }>;
}

export interface AuthService {
  signInWithEmail: (credentials: LoginCredentials) => Promise<AuthActionResult>;
  signUpWithEmail: (credentials: RegisterCredentials) => Promise<AuthActionResult>;
  signInWithGoogle: (redirectTo: string) => Promise<AuthActionResult>;
}

function mapOAuthError(error: unknown): AuthErrorCode {
  const mapped = mapAuthError(error);
  return mapped === "unknown" ? "oauthFailed" : mapped;
}

async function runAuthRequest(
  getClient: () => AuthClientAdapter,
  execute: (
    auth: AuthClientAdapter,
  ) => Promise<{ requiresEmailConfirmation: boolean; error: unknown }>,
  resolveErrorCode: (error: unknown) => AuthErrorCode = mapAuthError,
): Promise<AuthActionResult> {
  try {
    const { requiresEmailConfirmation, error } = await execute(getClient());
    if (error) {
      return { ok: false, errorCode: resolveErrorCode(error) };
    }

    return { ok: true, requiresEmailConfirmation };
  } catch (error) {
    return { ok: false, errorCode: resolveErrorCode(error) };
  }
}

export function createAuthService(
  getClient: () => AuthClientAdapter = () => createSupabaseBrowserClient().auth,
): AuthService {
  return {
    signInWithEmail(credentials) {
      return runAuthRequest(getClient, async (auth) => {
        const { error } = await auth.signInWithPassword({
          email: credentials.email,
          password: credentials.password,
        });
        return { error, requiresEmailConfirmation: false };
      });
    },

    signUpWithEmail(credentials) {
      return runAuthRequest(getClient, async (auth) => {
        const { data, error } = await auth.signUp({
          email: credentials.email,
          password: credentials.password,
          options: {
            data: { full_name: credentials.fullName },
            ...(credentials.emailRedirectTo
              ? { emailRedirectTo: credentials.emailRedirectTo }
              : {}),
          },
        });
        return { error, requiresEmailConfirmation: !data.session };
      });
    },

    signInWithGoogle(redirectTo) {
      return runAuthRequest(
        getClient,
        async (auth) => {
          const { error } = await auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo },
          });
          return { error, requiresEmailConfirmation: false };
        },
        mapOAuthError,
      );
    },
  };
}

export const authService = createAuthService();
