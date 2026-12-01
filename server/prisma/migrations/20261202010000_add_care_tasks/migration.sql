-- Plant care: manual, user-owned care tasks and their completion history.
-- CreateEnum
CREATE TYPE "CareTaskType" AS ENUM ('WATERING', 'FERTILIZING', 'PRUNING', 'REPOTTING', 'PEST_CHECK', 'OTHER');

-- CreateTable
CREATE TABLE "CareTask" (
    "id" UUID NOT NULL,
    "plantId" UUID NOT NULL,
    "type" "CareTaskType" NOT NULL DEFAULT 'OTHER',
    "title" VARCHAR(120) NOT NULL,
    "notes" TEXT,
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "completionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CareTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CareTask_plantId_completedAt_idx" ON "CareTask"("plantId", "completedAt");

-- CreateIndex
CREATE INDEX "CareTask_plantId_dueAt_idx" ON "CareTask"("plantId", "dueAt");

-- AddForeignKey
ALTER TABLE "CareTask" ADD CONSTRAINT "CareTask_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "Plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written: a completion note can only exist on a completed task; text bounds as defence in depth.
ALTER TABLE "CareTask" ADD CONSTRAINT "CareTask_completion_consistent" CHECK ("completionNote" IS NULL OR "completedAt" IS NOT NULL);
ALTER TABLE "CareTask" ADD CONSTRAINT "CareTask_text_length" CHECK (char_length("title") >= 1 AND ("notes" IS NULL OR char_length("notes") <= 1000) AND ("completionNote" IS NULL OR char_length("completionNote") <= 1000));
