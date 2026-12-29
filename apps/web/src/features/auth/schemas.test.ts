import {
  sanitizeRedirectPath,
  validateLoginCredentials,
  validateRegisterCredentials,
} from "./schemas";

describe("auth schemas", () => {
  describe("validation contract", () => {
    it("trims email and fullName before returning parsed data", () => {
      expect(
        validateLoginCredentials({
          email: "  marina@caisdigital.com.br  ",
          password: "secret-password",
        }),
      ).toEqual({
        success: true,
        data: {
          email: "marina@caisdigital.com.br",
          password: "secret-password",
        },
      });

      expect(
        validateRegisterCredentials({
          fullName: "  Marina Costa  ",
          email: "  marina@caisdigital.com.br  ",
          password: "strong-password",
        }),
      ).toEqual({
        success: true,
        data: {
          fullName: "Marina Costa",
          email: "marina@caisdigital.com.br",
          password: "strong-password",
        },
      });
    });

    it("keeps only the first error per field (required before format/length)", () => {
      expect(validateLoginCredentials({ email: "   ", password: "" })).toEqual({
        success: false,
        errors: {
          email: "emailRequired",
          password: "passwordRequired",
        },
      });

      expect(
        validateRegisterCredentials({ fullName: "", email: "", password: "" }),
      ).toEqual({
        success: false,
        errors: {
          fullName: "fullNameRequired",
          email: "emailRequired",
          password: "passwordRequired",
        },
      });
    });
  });

  describe("sanitizeRedirectPath", () => {
    it("allows safe relative paths", () => {
      expect(sanitizeRedirectPath("/vagas")).toBe("/vagas");
      expect(sanitizeRedirectPath("/en/jobs?remote=true")).toBe("/en/jobs?remote=true");
    });

    it("falls back to root for external URLs, protocol-relative paths, or empty values", () => {
      expect(sanitizeRedirectPath("https://evil.example")).toBe("/");
      expect(sanitizeRedirectPath("//evil.example")).toBe("/");
      expect(sanitizeRedirectPath(null)).toBe("/");
      expect(sanitizeRedirectPath(undefined)).toBe("/");
    });
  });
});
