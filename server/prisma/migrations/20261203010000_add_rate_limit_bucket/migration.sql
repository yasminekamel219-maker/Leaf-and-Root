-- Shared credential rate-limit counters (see RateLimitBucket in schema.prisma).
-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" VARCHAR(128) NOT NULL,
    "hits" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");
