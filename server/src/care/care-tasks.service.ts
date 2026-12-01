import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { atLeastOneField, atLeastOneMessage, text } from "../catalog/catalog.schemas.js";
import { paginationShape, requireUuid } from "../common/query.js";
import type { Prisma } from "../generated/prisma/client.js";
import { ownedPlantWhere } from "../plants/plants.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

export const CARE_TASK_TYPES = ["WATERING", "FERTILIZING", "PRUNING", "REPOTTING", "PEST_CHECK", "OTHER"] as const;

/** ISO-8601 instant with an explicit offset ("Z" or "+02:00"); stored as UTC, never reinterpreted. */
const dueAt = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .nullable();
const fields = {
  type: z.enum(CARE_TASK_TYPES),
  title: text(120),
  notes: text(1000).nullable(),
  dueAt,
};

export const createCareTaskSchema = z
  .object({
    title: fields.title,
    type: fields.type.optional(),
    notes: fields.notes.optional(),
    dueAt: fields.dueAt.optional(),
  })
  .strict();
export const updateCareTaskSchema = z
  .object({
    title: fields.title.optional(),
    type: fields.type.optional(),
    notes: fields.notes.optional(),
    dueAt: fields.dueAt.optional(),
  })
  .strict()
  .refine(atLeastOneField, atLeastOneMessage);
export const completeCareTaskSchema = z.object({ note: text(1000).optional() }).strict();
export const listCareTasksQuerySchema = z
  .object({ ...paginationShape, status: z.enum(["pending", "completed", "all"]).default("all") })
  .strict();

type CreateInput = z.infer<typeof createCareTaskSchema>;
type UpdateInput = z.infer<typeof updateCareTaskSchema>;
type ListQuery = z.infer<typeof listCareTasksQuerySchema>;

const select = {
  id: true,
  plantId: true,
  type: true,
  title: true,
  notes: true,
  dueAt: true,
  completedAt: true,
  completionNote: true,
  createdAt: true,
  updatedAt: true,
} as const;
const PLANT_NOT_FOUND = "Plant not found";
const TASK_NOT_FOUND = "Care task not found";

/**
 * Manual care tasks. Every query filters through the plant relation (`plant: ownedPlantWhere(userId)`)
 * inside the database call, so another user's plant or task is indistinguishable from a missing one.
 * No recurrence, reminders or computed schedules (CARE-1, N-2).
 */
@Injectable()
export class CareTasksService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, plantId: string, input: CreateInput) {
    await this.assertPlant(userId, plantId);
    return this.prisma.careTask.create({ data: { ...input, plantId }, select });
  }

  async listForPlant(userId: string, plantId: string, query: ListQuery) {
    await this.assertPlant(userId, plantId);
    return this.list({ plantId, plant: ownedPlantWhere(userId) }, query);
  }

  /** Every task across the caller's (non-deleted) plants, e.g. "what is pending today". */
  listAll(userId: string, query: ListQuery) {
    return this.list({ plant: ownedPlantWhere(userId) }, query);
  }

  async get(userId: string, plantId: string, taskId: string) {
    const task = await this.prisma.careTask.findFirst({ where: this.scope(userId, plantId, taskId), select });
    if (!task) throw new NotFoundException(TASK_NOT_FOUND);
    return task;
  }

  /** Only pending tasks are editable: a completed task is history (409 TASK_COMPLETED). */
  async update(userId: string, plantId: string, taskId: string, input: UpdateInput) {
    const { count } = await this.prisma.careTask.updateMany({
      where: { ...this.scope(userId, plantId, taskId), completedAt: null },
      data: input,
    });
    if (count === 0) await this.explainNoMatch(userId, plantId, taskId, "TASK_COMPLETED", "A completed task cannot be edited");
    return this.get(userId, plantId, taskId);
  }

  /** Completes once; the first completion time and note are preserved (409 on a second attempt). */
  async complete(userId: string, plantId: string, taskId: string, note?: string) {
    const { count } = await this.prisma.careTask.updateMany({
      where: { ...this.scope(userId, plantId, taskId), completedAt: null },
      data: { completedAt: new Date(), completionNote: note ?? null },
    });
    if (count === 0) await this.explainNoMatch(userId, plantId, taskId, "ALREADY_COMPLETED", "This task is already completed");
    return this.get(userId, plantId, taskId);
  }

  private async list(where: Prisma.CareTaskWhereInput, { limit, offset, status }: ListQuery) {
    const filtered: Prisma.CareTaskWhereInput = {
      ...where,
      ...(status === "pending" ? { completedAt: null } : status === "completed" ? { completedAt: { not: null } } : {}),
    };
    // Pending: soonest due first (undated last). Completed (care history): most recent first.
    const orderBy: Prisma.CareTaskOrderByWithRelationInput[] =
      status === "completed"
        ? [{ completedAt: "desc" }, { id: "asc" }]
        : [{ completedAt: { sort: "desc", nulls: "first" } }, { dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }];
    const [tasks, total] = await this.prisma.$transaction([
      this.prisma.careTask.findMany({
        where: filtered,
        orderBy,
        skip: offset,
        take: limit,
        select: { ...select, plant: { select: { id: true, name: true } } },
      }),
      this.prisma.careTask.count({ where: filtered }),
    ]);
    return { tasks, meta: { total, limit, offset } };
  }

  private scope(userId: string, plantId: string, taskId: string): Prisma.CareTaskWhereInput {
    return {
      id: requireUuid(taskId, TASK_NOT_FOUND),
      plantId: requireUuid(plantId, TASK_NOT_FOUND),
      plant: ownedPlantWhere(userId),
    };
  }

  private async explainNoMatch(userId: string, plantId: string, taskId: string, code: string, message: string): Promise<never> {
    await this.get(userId, plantId, taskId); // 404 when missing or not the caller's
    throw new ConflictException({ code, message });
  }

  private async assertPlant(userId: string, plantId: string) {
    const plant = await this.prisma.plant.findFirst({
      where: { id: requireUuid(plantId, PLANT_NOT_FOUND), ...ownedPlantWhere(userId) },
      select: { id: true },
    });
    if (!plant) throw new NotFoundException(PLANT_NOT_FOUND);
  }
}
