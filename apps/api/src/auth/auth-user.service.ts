import { ConflictException, Injectable } from "@nestjs/common";
import { UserRole } from "../generated/prisma/enums";
import { isPrismaUniqueConstraintError } from "../prisma/prisma-errors";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser, ValidatedJwtClaims } from "./auth.types";

const AUTHENTICATED_USER_SELECT = {
  id: true,
  email: true,
  role: true,
} as const;

const USER_ACCOUNT_CONFLICT_MESSAGE = "User account conflicts with an existing record";

@Injectable()
export class AuthUserService {
  constructor(private readonly prisma: PrismaService) {}

  // Avoid prisma.user.upsert so steady-state reads never perform writes or touch `role`.
  async syncUserFromClaims(jwtClaims: ValidatedJwtClaims): Promise<AuthenticatedUser> {
    const persistedUser =
      (await this.findUserById(jwtClaims.id)) ?? (await this.createUser(jwtClaims));

    if (persistedUser.email === jwtClaims.email) {
      return persistedUser;
    }

    return this.updateEmail(persistedUser.id, jwtClaims.email);
  }

  private async createUser(jwtClaims: ValidatedJwtClaims): Promise<AuthenticatedUser> {
    try {
      return await this.prisma.user.create({
        data: {
          id: jwtClaims.id,
          email: jwtClaims.email,
          role: UserRole.USER,
        },
        select: AUTHENTICATED_USER_SELECT,
      });
    } catch (error) {
      if (!isPrismaUniqueConstraintError(error)) {
        throw error;
      }

      return this.recoverFromCreateConflict(jwtClaims.id);
    }
  }

  // P2002 on create means either a concurrent first-request race on the same `id`
  // (recoverable) or a unique `email` owned by a different user (409 Conflict).
  private async recoverFromCreateConflict(userId: string): Promise<AuthenticatedUser> {
    const concurrentlyCreatedUser = await this.findUserById(userId);
    if (!concurrentlyCreatedUser) {
      throw new ConflictException(USER_ACCOUNT_CONFLICT_MESSAGE);
    }

    return concurrentlyCreatedUser;
  }

  private async updateEmail(userId: string, incomingEmail: string): Promise<AuthenticatedUser> {
    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: { email: incomingEmail },
        select: AUTHENTICATED_USER_SELECT,
      });
    } catch (error) {
      if (!isPrismaUniqueConstraintError(error)) {
        throw error;
      }

      const latestPersistedUser = await this.findUserById(userId);
      if (latestPersistedUser?.email === incomingEmail) {
        return latestPersistedUser;
      }

      throw new ConflictException(USER_ACCOUNT_CONFLICT_MESSAGE);
    }
  }

  private findUserById(userId: string): Promise<AuthenticatedUser | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: AUTHENTICATED_USER_SELECT,
    });
  }
}
