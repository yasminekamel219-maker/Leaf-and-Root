import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "../generated/prisma/client.js";

/**
 * The per-request database transaction. While a request runs inside it, PrismaService routes every
 * model call, raw query and nested `$transaction` to this transaction, whose `app.rls`/`app.user_id`
 * settings make PostgreSQL row-level security enforce ownership (see the runtime_role_and_rls migration).
 */
export const requestTransaction = new AsyncLocalStorage<Prisma.TransactionClient>();
