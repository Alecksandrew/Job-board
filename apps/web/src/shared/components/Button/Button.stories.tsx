import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Button } from "./Button";

const meta: Meta<typeof Button> = {
  title: "Shared/Button",
  component: Button,
  tags: ["autodocs"],
  parameters: {
    layout: "centered",
  },
  args: {
    children: "Entrar",
    variant: "primary",
    disabled: false,
  },
  decorators: [
    (Story) => (
      <div className="w-[372px] p-6">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof Button>;

export const Primary: Story = {};

export const Secondary: Story = {
  args: {
    variant: "secondary",
    children: "Continuar com Google",
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
    children: "Entrando...",
  },
};

export const Ghost: Story = {
  args: {
    variant: "ghost",
    children: "Voltar para vagas",
  },
};
