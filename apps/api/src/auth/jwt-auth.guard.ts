import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { Env } from "../config/env.validation";
import type { AuthenticatedRequest, AuthenticatedUser } from "./auth.types";
import { IS_PUBLIC_KEY } from "./public.decorator";

// Require ASCII space(s) after scheme so tabs or extra trailing segments are rejected.
const BEARER_HEADER_PATTERN = /^bearer +(\S+)$/i;

function extractBearerToken(authorization: string | string[] | undefined): string | null {
  if (typeof authorization !== "string") {
    return null;
  }

  const match = authorization.trim().match(BEARER_HEADER_PATTERN);
  return match?.[1] ?? null;
}

function getNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function buildAuthenticatedUser(payload: JWTPayload): AuthenticatedUser {
  const sub = getNonEmptyString(payload.sub);
  if (!sub) {
    throw new UnauthorizedException("Invalid or expired authentication token");
  }

  const user: AuthenticatedUser = { sub };
  const email = getNonEmptyString(payload.email);
  const role = getNonEmptyString(payload.role);

  if (email !== undefined) {
    user.email = email;
  }
  if (role !== undefined) {
    user.role = role;
  }

  return user;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(
    private readonly reflector: Reflector,
    configService: ConfigService<Env, true>,
  ) {
    const supabaseUrl = configService.get("SUPABASE_URL", { infer: true });
    this.issuer = `${supabaseUrl}/auth/v1`;
    this.audience = configService.get("SUPABASE_JWT_AUDIENCE", { infer: true });
    this.jwks = createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException("Missing or malformed authorization header");
    }

    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ["ES256", "RS256"],
      });

      request.user = buildAuthenticatedUser(payload);
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException("Invalid or expired authentication token");
    }
  }
}
