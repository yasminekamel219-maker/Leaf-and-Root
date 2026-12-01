import { NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client.js";

/** Shared offset pagination: `limit` 1–100 (default 20), `offset` ≥ 0. */
export const paginationShape = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
};

export const paginationQuerySchema = z.object(paginationShape).strict();
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

const uuid = z.uuid();

/** A malformed id can never match a row, so it gets the same 404 as a missing one. */
export function requireUuid(id: string, notFoundMessage: string): string {
  if (!uuid.safeParse(id).success) throw new NotFoundException(notFoundMessage);
  return id;
}

export function isPrismaError(error: unknown, code: "P2002" | "P2003" | "P2025"): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

/** Store-wide currency for every price and total. Provisional single-currency assumption (see docs). */
export const STORE_CURRENCY = "USD";
