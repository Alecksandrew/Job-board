import { validateLoginCredentials, validateRegisterCredentials } from "./schemas";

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

      expect(validateRegisterCredentials({ fullName: "", email: "", password: "" })).toEqual({
        success: false,
        errors: {
          fullName: "fullNameRequired",
          email: "emailRequired",
          password: "passwordRequired",
        },
      });
    });

    it("rejects malformed email addresses with emailInvalid", () => {
      expect(
        validateLoginCredentials({ email: "not-an-email", password: "secret-password" }),
      ).toEqual({
        success: false,
        errors: {
          email: "emailInvalid",
        },
      });
    });
  });
});
