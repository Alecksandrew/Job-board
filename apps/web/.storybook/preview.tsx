import type { Preview } from "@storybook/nextjs-vite";
import { NextIntlClientProvider } from "next-intl";
import { useEffect } from "react";
import ptBRCommon from "../messages/pt-BR/common.json";
import ptBRAuth from "../messages/pt-BR/auth.json";
import enCommon from "../messages/en/common.json";
import enAuth from "../messages/en/auth.json";
import "../src/app/globals.css";

const messagesByLocale = {
  "pt-BR": { ...ptBRCommon, ...ptBRAuth },
  en: { ...enCommon, ...enAuth },
} as const;

type StoryLocale = keyof typeof messagesByLocale;

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "Color theme for components",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "dark", title: "Dark" },
          { value: "light", title: "Light" },
        ],
        dynamicTitle: true,
      },
    },
    locale: {
      description: "Internationalization locale",
      toolbar: {
        title: "Locale",
        icon: "globe",
        items: [
          { value: "pt-BR", title: "Português (BR)" },
          { value: "en", title: "English" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    theme: "dark",
    locale: "pt-BR",
  },
  parameters: {
    layout: "fullscreen",
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
  decorators: [
    (Story, context) => {
      const theme = (context.globals.theme as "dark" | "light") ?? "dark";
      const locale = (context.globals.locale as StoryLocale) ?? "pt-BR";
      const messages = messagesByLocale[locale] ?? messagesByLocale["pt-BR"];

      useEffect(() => {
        const root = document.documentElement;
        root.classList.toggle("dark", theme === "dark");
        root.lang = locale;
      }, [theme, locale]);

      return (
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="America/Sao_Paulo">
          <div className={theme === "dark" ? "dark bg-canvas text-fg" : "bg-canvas text-fg"}>
            <Story />
          </div>
        </NextIntlClientProvider>
      );
    },
  ],
};

export default preview;
