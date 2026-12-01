import { type ThrottlerStorage, ThrottlerStorageService } from "@nestjs/throttler";
import type { PrismaService } from "../prisma/prisma.service.js";

type StorageRecord = Awaited<ReturnType<ThrottlerStorage["increment"]>>;

/**
 * Credential throttlers (login, register, password change) count in PostgreSQL so a limit holds
 * across every API instance and survives restarts; an in-memory counter would reset per instance.
 * The general per-minute "default" throttler stays in memory: it runs on every request and a
 * per-instance approximation is fine for it.
 *
 * Fixed window: the first hit opens a `ttl` window; once hits exceed `limit` the key is blocked
 * until the window ends. One atomic upsert per hit, so concurrent requests cannot both slip through.
 */
export class PostgresThrottlerStorage implements ThrottlerStorage {
  private readonly memory = new ThrottlerStorageService();

  constructor(private readonly prisma: PrismaService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<StorageRecord> {
    if (throttlerName === "default") {
      return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
    }
    const rows = await this.prisma.$queryRaw<{ hits: number; secondsLeft: number }[]>`
      INSERT INTO "RateLimitBucket" ("key", "hits", "expiresAt")
      VALUES (${key}, 1, now() + ${ttl} * interval '1 millisecond')
      ON CONFLICT ("key") DO UPDATE SET
        "hits" = CASE WHEN "RateLimitBucket"."expiresAt" <= now() THEN 1 ELSE "RateLimitBucket"."hits" + 1 END,
        "expiresAt" = CASE WHEN "RateLimitBucket"."expiresAt" <= now() THEN EXCLUDED."expiresAt"
                           ELSE "RateLimitBucket"."expiresAt" END
      RETURNING "hits", GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("expiresAt" - now()))))::int AS "secondsLeft"`;
    const row = rows[0];
    if (!row) throw new Error("Rate-limit upsert returned no row");
    // Keeps the table bounded without a scheduler.
    if (Math.random() < 0.01) {
      await this.prisma.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "expiresAt" < now()`;
    }
    const isBlocked = row.hits > limit;
    return {
      totalHits: row.hits,
      timeToExpire: row.secondsLeft,
      isBlocked,
      timeToBlockExpire: isBlocked ? row.secondsLeft : 0,
    };
  }

  onApplicationShutdown(): void {
    this.memory.onApplicationShutdown();
  }
}
