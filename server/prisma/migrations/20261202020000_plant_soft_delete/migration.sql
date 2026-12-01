-- Provisional, reversible plant soft delete (PM-6). Nullable column: existing rows stay active.
-- AlterTable
ALTER TABLE "Plant" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Plant_userId_deletedAt_idx" ON "Plant"("userId", "deletedAt");

