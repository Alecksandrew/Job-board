import { act, renderHook } from "@testing-library/react";
import type { AuthService } from "../../services/authService/authService";
import { useAuthForm } from "./useAuthForm";

function createFakeService(overrides?: Partial<AuthService>): AuthService {
  return {
    signInWithEmail: jest.fn().mockResolvedValue({ ok: true, requiresEmailConfirmation: false }),
    signUpWithEmail: jest.fn().mockResolvedValue({ ok: true, requiresEmailConfirmation: true }),
    signInWithGoogle: jest.fn().mockResolvedValue({ ok: true, requiresEmailConfirmation: false }),
    ...overrides,
  };
}

describe("useAuthForm", () => {
  it("validates login form before calling authService", async () => {
    const service = createFakeService();
    const { result } = renderHook(() => useAuthForm({ mode: "login", service }));

    await act(async () => {
      await result.current.handleSubmit();
    });

    expect(service.signInWithEmail).not.toHaveBeenCalled();
    expect(result.current.fieldErrors).toEqual({
      email: "emailRequired",
      password: "passwordRequired",
    });
  });

  it("clears field error when the user edits that field", async () => {
    const service = createFakeService();
    const { result } = renderHook(() => useAuthForm({ mode: "login", service }));

    await act(async () => {
      await result.current.handleSubmit();
    });

    act(() => {
      result.current.setFieldValue("email", "marina@caisdigital.com.br");
    });

    expect(result.current.fieldErrors.email).toBeUndefined();
    expect(result.current.fieldErrors.password).toBe("passwordRequired");
  });

  it("submits valid login credentials and invokes onSuccess", async () => {
    const service = createFakeService();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useAuthForm({ mode: "login", service, onSuccess }));

    act(() => {
      result.current.setFieldValue("email", "marina@caisdigital.com.br");
      result.current.setFieldValue("password", "secret-pass");
    });

    await act(async () => {
      await result.current.handleSubmit();
    });

    expect(service.signInWithEmail).toHaveBeenCalledWith({
      email: "marina@caisdigital.com.br",
      password: "secret-pass",
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(result.current.formError).toBeNull();
  });

  it("sets confirmationEmail when registration requires email confirmation", async () => {
    const service = createFakeService({
      signUpWithEmail: jest.fn().mockResolvedValue({ ok: true, requiresEmailConfirmation: true }),
    });
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useAuthForm({ mode: "register", service, onSuccess }));

    act(() => {
      result.current.setFieldValue("fullName", "Marina Costa");
      result.current.setFieldValue("email", "marina@caisdigital.com.br");
      result.current.setFieldValue("password", "strong-password");
    });

    await act(async () => {
      await result.current.handleSubmit();
    });

    expect(result.current.confirmationEmail).toBe("marina@caisdigital.com.br");
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("sets formError when signInWithGoogle fails", async () => {
    const service = createFakeService({
      signInWithGoogle: jest.fn().mockResolvedValue({ ok: false, errorCode: "oauthFailed" }),
    });
    const { result } = renderHook(() => useAuthForm({ mode: "login", service }));

    await act(async () => {
      await result.current.handleGoogleAuth();
    });

    expect(result.current.formError).toBe("oauthFailed");
    expect(result.current.isGoogleLoading).toBe(false);
  });

  it("toggles password visibility", () => {
    const service = createFakeService();
    const { result } = renderHook(() => useAuthForm({ mode: "login", service }));

    expect(result.current.showPassword).toBe(false);

    act(() => {
      result.current.togglePasswordVisibility();
    });

    expect(result.current.showPassword).toBe(true);
  });
});
