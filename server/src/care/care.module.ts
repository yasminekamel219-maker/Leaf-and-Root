import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { CareTasksController } from "./care-tasks.controller.js";
import { CareTasksService } from "./care-tasks.service.js";

@Module({
  imports: [AuthModule],
  controllers: [CareTasksController],
  providers: [CareTasksService],
})
export class CareModule {}
