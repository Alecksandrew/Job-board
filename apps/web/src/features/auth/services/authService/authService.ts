import { createSupabaseBrowserClient } from "@/shared/api/supabase/client";
import type { AuthActionResult, LoginCredentials, RegisterCredentials } from "../../types";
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

export function createAuthService(
  getClient: () => AuthClientAdapter = () => createSupabaseBrowserClient().auth,
): AuthService {
  return {
    async signInWithEmail(credentials) {
      try {
        const auth = getClient();
        const { error } = await auth.signInWithPassword({
          email: credentials.email,
          password: credentials.password,
        });

        if (error) {
          return { ok: false, errorCode: mapAuthError(error) };
        }

        return { ok: true, requiresEmailConfirmation: false };
      } catch (error) {
        return { ok: false, errorCode: mapAuthError(error) };
      }
    },

    async signUpWithEmail(credentials) {
      try {
        const auth = getClient();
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

        if (error) {
          return { ok: false, errorCode: mapAuthError(error) };
        }

        return {
          ok: true,
          requiresEmailConfirmation: !data.session,
        };
      } catch (error) {
        return { ok: false, errorCode: mapAuthError(error) };
      }
    },

    async signInWithGoogle(redirectTo) {
      try {
        const auth = getClient();
        const { error } = await auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo },
        });

        if (error) {
          const mapped = mapAuthError(error);
          return {
            ok: false,
            errorCode: mapped === "unknown" ? "oauthFailed" : mapped,
          };
        }

        return { ok: true, requiresEmailConfirmation: false };
      } catch (error) {
        const mapped = mapAuthError(error);
        return {
          ok: false,
          errorCode: mapped === "unknown" ? "oauthFailed" : mapped,
        };
      }
    },
  };
}

export const authService = createAuthService();
