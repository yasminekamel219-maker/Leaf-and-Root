import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BlogsAdminController, BlogsController } from "./blogs.controller.js";
import { BlogsService } from "./blogs.service.js";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [BlogsController, BlogsAdminController],
  providers: [BlogsService],
})
export class BlogsModule {}
