import type { AbstractHttpAdapter } from "@nestjs/core";
import { getEnv } from "../config/env.js";
import { sessionCookieName } from "./session-auth.guard.js";

const attributes = () => ({
  httpOnly: true,
  secure: getEnv().NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
});

export function setSessionCookie(adapter: AbstractHttpAdapter, response: unknown, token: string, expiresAt: Date) {
  adapter.setCookie(response, sessionCookieName(), token, { ...attributes(), expires: expiresAt });
}

/** Same attributes as when set: browsers only drop a __Host- cookie on a matching Secure, Path=/ clear. */
export function clearSessionCookie(adapter: AbstractHttpAdapter, response: unknown) {
  adapter.clearCookie(response, sessionCookieName(), attributes());
}

/** Bearer clients get a rotated token in the body; browsers get it as a cookie only. */
export function usesBearer(headers: { authorization?: string }): boolean {
  return headers.authorization?.split(" ", 1)[0]?.toLowerCase() === "bearer";
}
