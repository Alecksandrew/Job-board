import { sanitizeRedirectPath } from "./sanitizeRedirectPath";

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
