import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { from, lastValueFrom, type Observable } from "rxjs";
import { PrismaService } from "./prisma.service.js";
import { requestTransaction } from "./request-context.js";

const RLS_EXEMPT = "db:rls-exempt";

/**
 * For routes that must read or write rows before (or without) a known user, e.g. login and register
 * creating sessions. Application checks still apply there; keep this list tiny.
 */
export const RlsExempt = () => SetMetadata(RLS_EXEMPT, true);

type RequestWithAuth = { auth?: { user: { id: string } }; rlsBypass?: boolean };

/**
 * Runs each handler inside one transaction with `app.rls = 'on'` and `app.user_id` = the session's
 * user (empty for anonymous requests). PostgreSQL then hides and refuses other users' rows in the
 * per-user tables even if a query forgets its ownership filter. Admin routes (AdminGuard sets
 * `rlsBypass`) and @RlsExempt routes run without it.
 */
@Injectable()
export class RlsInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const exempt = this.reflector.getAllAndOverride<boolean>(RLS_EXEMPT, [context.getHandler(), context.getClass()]);
    if (exempt || request.rlsBypass) return next.handle();

    const userId = request.auth?.user.id ?? "";
    return from(
      this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.rls', 'on', true), set_config('app.user_id', ${userId}, true)`;
          return requestTransaction.run(tx, () => lastValueFrom(next.handle(), { defaultValue: undefined }));
        },
        { maxWait: 10_000, timeout: 20_000 },
      ),
    );
  }
}
