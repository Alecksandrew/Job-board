export function sanitizeRedirectPath(nextPath: string | null | undefined): string {
  if (!nextPath) {
    return "/";
  }

  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }

  return trimmed;
}
