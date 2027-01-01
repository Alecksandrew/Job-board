import type { Request } from "express";
import type { UserRole } from "../generated/prisma/enums";

export interface ValidatedJwtClaims {
  id: string;
  email: string;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
