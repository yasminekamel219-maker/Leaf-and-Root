import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from "@nestjs/common";
import type { Request } from "express";
import { getEnv } from "../config/env.js";
import { AuthService, type PublicUser } from "./auth.service.js";

export const SESSION_COOKIE = "leaf_root_session";
/** Production name: the __Host- prefix makes browsers refuse a copy set by a sibling subdomain. */
export const SECURE_SESSION_COOKIE = "__Host-leaf_root_session";

/** Cookie name for this environment (the __Host- prefix needs HTTPS, so production only). */
export function sessionCookieName(): string {
  return getEnv().NODE_ENV === "production" ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
}

export type AuthenticatedRequest = Request & { auth: { user: PublicUser; token: string; sessionId: string } };

/**
 * A Bearer header wins over the cookie so native clients are never confused by stale cookies. Any
 * other Authorization scheme (e.g. cached Basic credentials) is ignored, so it cannot hide the
 * cookie and turn a browser logout into a no-op.
 */
export function extractSessionToken(
  request: Pick<Request, "headers">,
  cookieName: string = SESSION_COOKIE,
): string | undefined {
  const authorization = request.headers.authorization;
  if (authorization) {
    const [scheme, value] = authorization.split(" ");
    if (scheme?.toLowerCase() === "bearer") return value || undefined;
  }
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === cookieName) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        // A malformed cookie is simply "no credentials" (401 / no-op logout), never a 500.
        return undefined;
      }
    }
  }
  return undefined;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractSessionToken(request, sessionCookieName());
    if (!token) throw new UnauthorizedException();
    request.auth = { ...(await this.authService.authenticate(token)), token };
    return true;
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): PublicUser =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().auth.user,
);
