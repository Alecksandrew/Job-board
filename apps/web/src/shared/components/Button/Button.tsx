"use client";

import { Button as BaseButton } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/shared/utils/cn/cn";

const buttonWrapperVariants = cva("inline-flex w-full transition-colors", {
  variants: {
    variant: {
      primary: "chamfer-bl-md",
      secondary: "bg-border-strong p-px chamfer-tl-md",
      ghost: "",
    },
  },
  defaultVariants: {
    variant: "primary",
  },
});

const buttonVariants = cva(
  "inline-flex w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap transition-colors focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-60",
  {
    variants: {
      variant: {
        primary:
          "h-[46px] bg-accent px-5 text-on-accent type-action hover:bg-action-hover active:bg-action-pressed disabled:bg-action-disabled disabled:text-fg-muted",
        secondary:
          "h-[44px] bg-subtle px-5 text-fg type-label chamfer-tl-md hover:bg-surface-active active:bg-surface",
        ghost: "h-auto px-2 py-1 text-fg-secondary type-label hover:text-fg",
      },
    },
    defaultVariants: {
      variant: "primary",
    },
  },
);

export interface ButtonProps
  extends
    Omit<ComponentPropsWithoutRef<typeof BaseButton>, "className">,
    VariantProps<typeof buttonVariants> {
  className?: string;
  wrapperClassName?: string;
}

export function Button({
  variant = "primary",
  className,
  wrapperClassName,
  children,
  ...props
}: ButtonProps) {
  return (
    <span className={cn(buttonWrapperVariants({ variant }), wrapperClassName)}>
      <BaseButton className={cn(buttonVariants({ variant }), className)} {...props}>
        {children}
      </BaseButton>
    </span>
  );
}
