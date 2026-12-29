import { mapAuthError } from "./mapAuthError";

describe("mapAuthError", () => {
  it("maps invalid login credentials to invalidCredentials", () => {
    expect(mapAuthError({ message: "Invalid login credentials" })).toBe("invalidCredentials");
  });

  it("maps unconfirmed email errors to emailNotConfirmed", () => {
    expect(mapAuthError({ message: "Email not confirmed" })).toBe("emailNotConfirmed");
  });

  it("maps already registered user errors to userAlreadyExists", () => {
    expect(mapAuthError({ message: "User already registered" })).toBe("userAlreadyExists");
    expect(mapAuthError({ code: "user_already_exists", message: "Exists" })).toBe(
      "userAlreadyExists",
    );
  });

  it("maps rate limit errors to rateLimited", () => {
    expect(mapAuthError({ status: 429, message: "Too many requests" })).toBe("rateLimited");
    expect(mapAuthError({ code: "over_request_rate_limit", message: "Rate limit" })).toBe(
      "rateLimited",
    );
  });

  it("maps missing Supabase config error to notConfigured", () => {
    expect(mapAuthError(new Error("SUPABASE_NOT_CONFIGURED"))).toBe("notConfigured");
  });

  it("falls back to unknown for unrecognized errors", () => {
    expect(mapAuthError({ message: "Something unexpected" })).toBe("unknown");
    expect(mapAuthError(null)).toBe("unknown");
  });
});
