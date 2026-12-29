import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge, validators } from "tailwind-merge";

/**
 * tailwind-merge configured for trampo. design system tokens and utilities
 * (see src/styles/theme.css and src/styles/utilities.css).
 */
const twMerge = extendTailwindMerge<"typography" | "focusRing" | "chamfer">({
  extend: {
    theme: {
      text: ["2xs", "display"],
      font: ["display"],
      tracking: ["display", "heading-lg", "heading-md", "heading-sm", "tag"],
      shadow: ["modal"],
      container: ["layout", "content"],
      spacing: [
        "gutter",
        "header",
        "control",
        "indicator",
        "switch-w",
        "switch-h",
        "thumb",
      ],
    },
    classGroups: {
      typography: [
        {
          type: [
            "display",
            "heading-lg",
            "heading-md",
            "heading-sm",
            "body",
            "body-sm",
            "label",
            "action",
            "caption",
            "data",
            "metadata",
            "tag",
          ],
        },
      ],
      focusRing: ["focus-ring", "focus-ring-error"],
      chamfer: [
        {
          chamfer: ["none", "sm", "md", "lg", validators.isArbitraryValue],
          "chamfer-tl": ["sm", "md", "lg", validators.isArbitraryValue],
          "chamfer-bl": ["sm", "md", "lg", validators.isArbitraryValue],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
