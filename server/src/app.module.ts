import { Module } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { minutes, ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { AuditModule } from "./audit/audit.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { BlogsModule } from "./blogs/blogs.module.js";
import { CartModule } from "./cart/cart.module.js";
import { CommunityModule } from "./community/community.module.js";
import { CareModule } from "./care/care.module.js";
import { CatalogModule } from "./catalog/catalog.module.js";
import { authThrottlers } from "./auth/auth-rate-limit.js";
import { PostgresThrottlerStorage } from "./auth/rate-limit.storage.js";
import { clientIp } from "./common/client-ip.js";
import { PrismaService } from "./prisma/prisma.service.js";
import { RlsInterceptor } from "./prisma/rls.interceptor.js";
import { getEnv } from "./config/env.js";
import { HealthController } from "./health.controller.js";
import { createPinoHttpOptions } from "./logging/logger.config.js";
import { IntegrationsModule } from "./integrations/integrations.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";
import { OrdersModule } from "./orders/orders.module.js";
import { PlantsModule } from "./plants/plants.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { UsersModule } from "./users/users.module.js";

@Module({
  imports: [
    LoggerModule.forRootAsync({
      useFactory: () => ({ pinoHttp: createPinoHttpOptions(getEnv()) }),
    }),
    // Read at app creation (not import time) so configuration and tests can change the limits.
    ThrottlerModule.forRootAsync({
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => ({
        throttlers: [
          { ttl: minutes(1), limit: 100 },
          ...authThrottlers(getEnv(), async (tokenHash) => {
            const session = await prisma.session.findFirst({
              where: { tokenHash, expiresAt: { gt: new Date() } },
              select: { userId: true },
            });
            return session?.userId;
          }),
        ],
        storage: new PostgresThrottlerStorage(prisma),
        getTracker: (request: Record<string, any>) => clientIp(request),
      }),
    }),
    PrismaModule,
    AuthModule,
    UsersModule,
    PlantsModule,
    CareModule,
    CatalogModule,
    BlogsModule,
    CommunityModule,
    CartModule,
    OrdersModule,
    NotificationsModule,
    AuditModule,
    IntegrationsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: RlsInterceptor },
  ],
})
export class AppModule {}
