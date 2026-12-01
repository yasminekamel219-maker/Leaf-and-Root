import { normalizeIp } from "@nestjs/throttler";
import { getEnv } from "../config/env.js";

type IpRequest = { ip?: string; headers?: Record<string, string | string[] | undefined> };

/**
 * The client address used for rate limiting. When CLIENT_IP_HEADER names a header that the hosting
 * platform itself overwrites on every request (Vercel: `x-vercel-forwarded-for`), its first entry
 * is used; otherwise Express's `req.ip` (governed by TRUST_PROXY). Never set it to a header clients
 * can supply unchanged, or anyone could pick their own rate-limit bucket.
 */
export function clientIp(request: IpRequest): string {
  const header = getEnv().CLIENT_IP_HEADER;
  if (header) {
    const value = request.headers?.[header];
    const first = (Array.isArray(value) ? value[0] : value)?.split(",", 1)[0]?.trim();
    if (first) return normalizeIp(first);
  }
  return request.ip ? normalizeIp(request.ip) : "";
}
