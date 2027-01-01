import { ConflictException, Injectable } from "@nestjs/common";
import { UserRole } from "../generated/prisma/enums";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser, ValidatedJwtClaims } from "./auth.types";

const USER_SELECT = {
  id: true,
  email: true,
  role: true,
} as const;

const CONFLICT_MESSAGE = "User account conflicts with an existing record";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

@Injectable()
export class AuthUserService {
  constructor(private readonly prisma: PrismaService) {}

  async provisionOrLoadUser(claims: ValidatedJwtClaims): Promise<AuthenticatedUser> {
    const existing = await this.findById(claims.id);
    if (existing) {
      if (existing.email === claims.email) {
        return existing;
      }

      return this.syncUserEmail(claims.id, claims.email);
    }

    try {
      return await this.prisma.user.create({
        data: {
          id: claims.id,
          email: claims.email,
          role: UserRole.USER,
        },
        select: USER_SELECT,
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const reloaded = await this.findById(claims.id);
      if (!reloaded) {
        throw new ConflictException(CONFLICT_MESSAGE);
      }

      if (reloaded.email === claims.email) {
        return reloaded;
      }

      return this.syncUserEmail(claims.id, claims.email);
    }
  }

  private findById(id: string): Promise<AuthenticatedUser | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: USER_SELECT,
    });
  }

  private async syncUserEmail(id: string, email: string): Promise<AuthenticatedUser> {
    try {
      return await this.prisma.user.update({
        where: { id },
        data: { email },
        select: USER_SELECT,
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const reloaded = await this.findById(id);
      if (reloaded && reloaded.email === email) {
        return reloaded;
      }

      throw new ConflictException(CONFLICT_MESSAGE);
    }
  }
}
