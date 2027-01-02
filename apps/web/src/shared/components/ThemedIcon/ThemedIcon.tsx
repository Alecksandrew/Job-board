import { cn } from "@/shared/utils/cn/cn";

export interface ThemedIconProps {
  lightSrc: string;
  darkSrc: string;
  width: number;
  height: number;
  className?: string;
}

export function ThemedIcon({ lightSrc, darkSrc, width, height, className }: ThemedIconProps) {
  return (
    <>
      <img
        src={lightSrc}
        alt=""
        aria-hidden="true"
        width={width}
        height={height}
        className={cn("shrink-0 dark:hidden", className)}
      />
      <img
        src={darkSrc}
        alt=""
        aria-hidden="true"
        width={width}
        height={height}
        className={cn("hidden shrink-0 dark:block", className)}
      />
    </>
  );
}
