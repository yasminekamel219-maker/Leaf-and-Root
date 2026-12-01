import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { paginationShape } from "../common/query.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

export type AuditEvent = {
  actorId: string;
  /** `<entity>.<verb>`, e.g. `product.update`. */
  action: string;
  entityType: string;
  entityId?: string;
  /** Safe business data only (changed catalogue fields, status from/to). Never credentials or tokens. */
  metadata?: Prisma.InputJsonValue;
};

export const listAuditLogsQuerySchema = z
  .object({
    ...paginationShape,
    entityType: z.string().trim().min(1).max(40).optional(),
    entityId: z.uuid().optional(),
    actorId: z.uuid().optional(),
    action: z.string().trim().min(1).max(64).optional(),
  })
  .strict();
type ListQuery = z.infer<typeof listAuditLogsQuerySchema>;

/** Append-only admin audit trail (a DB trigger rejects UPDATE/DELETE). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Call with the transaction that performs the change, so both commit or roll back together. */
  async record(tx: Prisma.TransactionClient, event: AuditEvent): Promise<void> {
    await tx.auditLog.create({ data: event, select: { id: true } });
  }

  async list({ limit, offset, ...filters }: ListQuery) {
    const where: Prisma.AuditLogWhereInput = filters;
    const [logs, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          createdAt: true,
          actor: { select: { id: true, name: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { logs, meta: { total, limit, offset } };
  }
}
