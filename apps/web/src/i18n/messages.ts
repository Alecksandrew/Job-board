import type { AppLocale } from "./routing";

export const MESSAGE_NAMESPACES = ["common", "auth"] as const;

export type MessageNamespace = (typeof MESSAGE_NAMESPACES)[number];

export async function loadLocaleMessages(
  locale: AppLocale,
  namespaces: readonly MessageNamespace[] = MESSAGE_NAMESPACES,
): Promise<Record<string, unknown>> {
  const entries = await Promise.all(
    namespaces.map(async (namespace) => {
      const mod = (await import(`../../messages/${locale}/${namespace}.json`)) as {
        default: Record<string, unknown>;
      };
      return mod.default;
    }),
  );

  return Object.assign({}, ...entries);
}
