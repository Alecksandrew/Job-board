import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, within } from "storybook/test";
import type { AuthService } from "../../services/authService/authService";
import { AuthPageView } from "./AuthPageView";

const mockSuccessService: AuthService = {
  signInWithEmail: async () => ({ ok: true, requiresEmailConfirmation: false }),
  signUpWithEmail: async () => ({ ok: true, requiresEmailConfirmation: true }),
  signInWithGoogle: async () => ({ ok: true, requiresEmailConfirmation: false }),
};

const mockErrorService: AuthService = {
  signInWithEmail: async () => ({ ok: false, errorCode: "invalidCredentials" }),
  signUpWithEmail: async () => ({ ok: false, errorCode: "userAlreadyExists" }),
  signInWithGoogle: async () => ({ ok: false, errorCode: "oauthFailed" }),
};

const mockSlowService: AuthService = {
  signInWithEmail: () => new Promise(() => {}),
  signUpWithEmail: () => new Promise(() => {}),
  signInWithGoogle: () => new Promise(() => {}),
};

const meta: Meta<typeof AuthPageView> = {
  title: "Features/Auth/AuthPageView",
  component: AuthPageView,
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
  },
  decorators: [
    (Story) => (
      <main className="flex min-h-dvh w-full flex-col items-center justify-center gap-[22px] bg-canvas px-5 py-10 text-fg">
        <Story />
      </main>
    ),
  ],
  args: {
    mode: "login",
    service: mockSuccessService,
    onSuccess: () => {},
  },
};

export default meta;
type Story = StoryObj<typeof AuthPageView>;

export const LoginDark: Story = {
  globals: { theme: "dark", locale: "pt-BR" },
  args: {
    mode: "login",
    initialValues: {
      email: "marina@caisdigital.com.br",
    },
  },
};

export const LoginLight: Story = {
  globals: { theme: "light", locale: "pt-BR" },
  args: {
    mode: "login",
    initialValues: {
      email: "marina@caisdigital.com.br",
    },
  },
};

export const LoginError: Story = {
  globals: { theme: "dark", locale: "pt-BR" },
  args: {
    mode: "login",
    service: mockErrorService,
    initialError: "invalidCredentials",
    initialValues: {
      email: "marina@caisdigital.com.br",
    },
  },
};

export const LoginLoading: Story = {
  globals: { theme: "dark", locale: "pt-BR" },
  args: {
    mode: "login",
    service: mockSlowService,
    initialValues: {
      email: "marina@caisdigital.com.br",
      password: "strong-password",
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const submitButton = canvas.getByRole("button", { name: /entrar/i });
    await userEvent.click(submitButton);
    await expect(submitButton).toBeDisabled();
  },
};

export const RegisterDark: Story = {
  globals: { theme: "dark", locale: "pt-BR" },
  args: {
    mode: "register",
    initialValues: {
      fullName: "Marina Costa",
    },
  },
};

export const RegisterLight: Story = {
  globals: { theme: "light", locale: "pt-BR" },
  args: {
    mode: "register",
    initialValues: {
      fullName: "Marina Costa",
    },
  },
};

export const RegisterEnglish: Story = {
  globals: { theme: "dark", locale: "en" },
  args: {
    mode: "register",
  },
};

export const ValidationAndPasswordToggle: Story = {
  globals: { theme: "dark", locale: "pt-BR" },
  args: {
    mode: "register",
    service: mockSuccessService,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const submitButton = canvas.getByRole("button", { name: /criar conta/i });
    await userEvent.click(submitButton);

    await expect(canvas.getByText(/informe seu nome completo/i)).toBeInTheDocument();

    const passwordInput = canvas.getByLabelText(/^senha$/i);
    await expect(passwordInput).toHaveAttribute("type", "password");

    const toggleButton = canvas.getByRole("button", { name: /mostrar senha/i });
    await userEvent.click(toggleButton);
    await expect(passwordInput).toHaveAttribute("type", "text");
  },
};
