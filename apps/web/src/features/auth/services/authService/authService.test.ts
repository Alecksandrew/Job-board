import { createAuthService, type AuthClientAdapter } from "./authService";

function createFakeAuthClient(overrides?: Partial<AuthClientAdapter>): AuthClientAdapter {
  return {
    signInWithPassword: jest.fn().mockResolvedValue({ data: { session: {} }, error: null }),
    signUp: jest
      .fn()
      .mockResolvedValue({ data: { session: null, user: { id: "user-1" } }, error: null }),
    signInWithOAuth: jest.fn().mockResolvedValue({ data: { url: "https://google.test" }, error: null }),
    ...overrides,
  };
}

describe("authService", () => {
  describe("signInWithEmail", () => {
    it("returns ok result when Supabase signInWithPassword succeeds", async () => {
      const client = createFakeAuthClient();
      const service = createAuthService(() => client);

      const result = await service.signInWithEmail({
        email: "marina@caisdigital.com.br",
        password: "strong-password",
      });

      expect(result).toEqual({ ok: true, requiresEmailConfirmation: false });
      expect(client.signInWithPassword).toHaveBeenCalledWith({
        email: "marina@caisdigital.com.br",
        password: "strong-password",
      });
    });

    it("maps Supabase credential errors to typed error codes", async () => {
      const client = createFakeAuthClient({
        signInWithPassword: jest
          .fn()
          .mockResolvedValue({ data: { session: null }, error: { message: "Invalid login credentials" } }),
      });
      const service = createAuthService(() => client);

      const result = await service.signInWithEmail({
        email: "marina@caisdigital.com.br",
        password: "wrong-password",
      });

      expect(result).toEqual({ ok: false, errorCode: "invalidCredentials" });
    });

    it("returns notConfigured when client factory throws SUPABASE_NOT_CONFIGURED", async () => {
      const service = createAuthService(() => {
        throw new Error("SUPABASE_NOT_CONFIGURED");
      });

      const result = await service.signInWithEmail({
        email: "marina@caisdigital.com.br",
        password: "strong-password",
      });

      expect(result).toEqual({ ok: false, errorCode: "notConfigured" });
    });
  });

  describe("signUpWithEmail", () => {
    it("passes full_name in user metadata and flags email confirmation when session is null", async () => {
      const client = createFakeAuthClient();
      const service = createAuthService(() => client);

      const result = await service.signUpWithEmail({
        fullName: "Marina Costa",
        email: "marina@caisdigital.com.br",
        password: "strong-password",
        emailRedirectTo: "http://localhost:3000/auth/callback",
      });

      expect(result).toEqual({ ok: true, requiresEmailConfirmation: true });
      expect(client.signUp).toHaveBeenCalledWith({
        email: "marina@caisdigital.com.br",
        password: "strong-password",
        options: {
          data: { full_name: "Marina Costa" },
          emailRedirectTo: "http://localhost:3000/auth/callback",
        },
      });
    });

    it("returns requiresEmailConfirmation false when session is immediately created", async () => {
      const client = createFakeAuthClient({
        signUp: jest
          .fn()
          .mockResolvedValue({ data: { session: { access_token: "abc" }, user: { id: "1" } }, error: null }),
      });
      const service = createAuthService(() => client);

      const result = await service.signUpWithEmail({
        fullName: "Marina Costa",
        email: "marina@caisdigital.com.br",
        password: "strong-password",
      });

      expect(result).toEqual({ ok: true, requiresEmailConfirmation: false });
    });
  });

  describe("signInWithGoogle", () => {
    it("calls signInWithOAuth with google provider and callback redirectTo", async () => {
      const client = createFakeAuthClient();
      const service = createAuthService(() => client);

      const result = await service.signInWithGoogle("http://localhost:3000/auth/callback");

      expect(result).toEqual({ ok: true, requiresEmailConfirmation: false });
      expect(client.signInWithOAuth).toHaveBeenCalledWith({
        provider: "google",
        options: {
          redirectTo: "http://localhost:3000/auth/callback",
        },
      });
    });

    it("maps OAuth errors to oauthFailed when unrecognized", async () => {
      const client = createFakeAuthClient({
        signInWithOAuth: jest
          .fn()
          .mockResolvedValue({ data: { url: null }, error: { message: "Provider disabled" } }),
      });
      const service = createAuthService(() => client);

      const result = await service.signInWithGoogle("http://localhost:3000/auth/callback");

      expect(result).toEqual({ ok: false, errorCode: "oauthFailed" });
    });
  });
});
