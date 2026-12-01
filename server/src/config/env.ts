import { z } from "zod";

const origin = z.string().refine(
  (value) => {
    try {
      const url = new URL(value);
      return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
    } catch {
      return false;
    }
  },
  { message: "must be an origin such as https://app.example.com (no path, no trailing slash)" },
);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  /** Set by hosting platforms such as Render; when present it wins over API_PORT. */
  PORT: z.coerce.number().int().min(1).max(65_535).optional(),
  /**
   * Number of reverse-proxy hops in front of the API whose X-Forwarded-For entries are trusted for the
   * client IP (rate limiting). 0 (default) trusts none, so a client cannot spoof its IP. Set it only to
   * the measured hop count of the real deployment.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  /**
   * Optional header the hosting platform overwrites with the real client IP (Vercel:
   * `x-vercel-forwarded-for`). When set it wins over TRUST_PROXY for rate limiting. Never name a
   * header that clients can send unchanged.
   */
  CLIENT_IP_HEADER: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "must be a header name such as x-vercel-forwarded-for")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Maximum PostgreSQL connections per API process (keep small on free tiers). */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((value) => /^postgres(ql)?:\/\//.test(value), {
      message: "must be a postgresql:// connection string",
    }),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /** Register/login attempts per client IP per 15 minutes (any email). Caps credential stuffing. */
  AUTH_RATE_LIMIT_IP: z.coerce.number().int().min(1).max(10_000).default(20),
  /** Register/login attempts per email per 15 minutes across all IPs. Caps distributed guessing. */
  AUTH_RATE_LIMIT_ACCOUNT: z.coerce.number().int().min(1).max(10_000).default(30),
  /** Content-creating requests (posts, comments, plants, tasks, orders) per session per minute. */
  WRITE_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(20),
  /** Comma-separated list of allowed browser origins. Empty disables CORS. */
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .pipe(z.array(origin)),
  /** Defaults to enabled outside production. */
  SWAGGER_ENABLED: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
});

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** A production database on another host must use TLS (e.g. Neon: `?sslmode=require`). */
function requiresTls(env: { NODE_ENV: string; DATABASE_URL: string }): boolean {
  if (env.NODE_ENV !== "production") return false;
  let url: URL;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    return false; // the URL format itself is already validated by the field schema
  }
  if (LOCAL_HOSTS.has(url.hostname)) return false;
  return !["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode") ?? "");
}

const checkedEnvSchema = envSchema.superRefine((env, context) => {
  if (requiresTls(env)) {
    context.addIssue({
      code: "custom",
      path: ["DATABASE_URL"],
      message: "a remote production database must set sslmode=require (or verify-full)",
    });
  }
});

export type Env = Omit<z.infer<typeof envSchema>, "SWAGGER_ENABLED"> & {
  SWAGGER_ENABLED: boolean;
};

/** Validates configuration and fails fast. Error text names keys only, never values. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = checkedEnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const { SWAGGER_ENABLED, ...rest } = result.data;
  return { ...rest, SWAGGER_ENABLED: SWAGGER_ENABLED ?? rest.NODE_ENV !== "production" };
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= loadEnv();
  return cached;
}

/** Test helper: forget the cached configuration. */
export function resetEnvCache(): void {
  cached = undefined;
}
