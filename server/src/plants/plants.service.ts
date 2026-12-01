import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import {
  type CreatePlantInput,
  type ListPlantsQuery,
  plantIdSchema,
  type UpdatePlantInput,
} from "./plants.schemas.js";

/** The plants a user may see or act on. Shared with dependent modules (care tasks). */
export const ownedPlantWhere = (userId: string) => ({ userId, deletedAt: null });

/** Fields that may leave the API. `userId` is intentionally absent. */
export const publicPlantSelect = {
  id: true,
  name: true,
  species: true,
  location: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const;

/**
 * Every query is scoped by `userId` inside the database call itself, so a plant that is missing and a
 * plant that belongs to someone else are indistinguishable (both are "not found"). There is no role
 * bypass.
 */
@Injectable()
export class PlantsService {
  constructor(private readonly prisma: PrismaService) {}

  create(userId: string, input: CreatePlantInput) {
    return this.prisma.plant.create({ data: { ...input, userId }, select: publicPlantSelect });
  }

  /** Active plants by default; `deleted` lists the caller's soft-deleted plants (most recently deleted first). */
  async list(userId: string, { limit, offset, deleted }: ListPlantsQuery) {
    const where = deleted ? { userId, deletedAt: { not: null } } : ownedPlantWhere(userId);
    const [plants, total] = await this.prisma.$transaction([
      this.prisma.plant.findMany({
        where,
        orderBy: deleted ? [{ deletedAt: "desc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: deleted ? { ...publicPlantSelect, deletedAt: true } : publicPlantSelect,
      }),
      this.prisma.plant.count({ where }),
    ]);
    return { plants, meta: { total, limit, offset } };
  }

  async get(userId: string, id: string) {
    const plant = await this.prisma.plant.findFirst({
      where: { id: this.validId(id), ...ownedPlantWhere(userId) },
      select: publicPlantSelect,
    });
    if (!plant) throw this.notFound();
    return plant;
  }

  /**
   * PROVISIONAL soft delete (PM-6): hides the plant and its care tasks without destroying anything.
   * A second delete answers 404 because the plant is no longer visible.
   */
  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.plant.updateMany({
      where: { id: this.validId(id), ...ownedPlantWhere(userId) },
      data: { deletedAt: new Date() },
    });
    if (count === 0) throw this.notFound();
  }

  /** Restores a soft-deleted plant (care tasks reappear unchanged). Idempotent for an active plant. */
  async restore(userId: string, id: string) {
    await this.prisma.plant.updateMany({
      where: { id: this.validId(id), userId, deletedAt: { not: null } },
      data: { deletedAt: null },
    });
    return this.get(userId, id);
  }

  async update(userId: string, id: string, input: UpdatePlantInput) {
    try {
      return await this.prisma.plant.update({
        where: { id: this.validId(id), ...ownedPlantWhere(userId) },
        data: input,
        select: publicPlantSelect,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw this.notFound();
      }
      throw error;
    }
  }

  /** A malformed id can never match a row, so it gets the same answer as a missing plant. */
  private validId(id: string): string {
    if (!plantIdSchema.safeParse(id).success) throw this.notFound();
    return id;
  }

  private notFound(): NotFoundException {
    return new NotFoundException("Plant not found");
  }
}
