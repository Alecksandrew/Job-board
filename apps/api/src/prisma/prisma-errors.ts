export const PRISMA_ERROR_CODES = {
  UNIQUE_VIOLATION: "P2002",
} as const;

export function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === PRISMA_ERROR_CODES.UNIQUE_VIOLATION
  );
}
