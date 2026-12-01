import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AuthenticatedRequest } from "./session-auth.guard.js";

/**
 * Must run after SessionAuthGuard: `@UseGuards(SessionAuthGuard, AdminGuard)`. The role is re-read
 * from the database on every request (it is never in the session or the client payload), so a
 * demotion takes effect immediately. There is no API that grants ADMIN (decision D5).
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { auth } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = await this.prisma.user.findUnique({ where: { id: auth.user.id }, select: { role: true } });
    if (user?.role !== "ADMIN") throw new ForbiddenException("Administrator access required");
    return true;
  }
}
