import { type CustomDecorator, SetMetadata } from "@nestjs/common";
import type { UserRole } from "../generated/prisma/enums";

export const ROLES_KEY = "roles";

export const Roles = (...roles: UserRole[]): CustomDecorator<typeof ROLES_KEY> =>
  SetMetadata(ROLES_KEY, roles);
