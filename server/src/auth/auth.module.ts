import { Module } from "@nestjs/common";
import { AccountSecurityController } from "./account-security.controller.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";

@Module({
  controllers: [AuthController, AccountSecurityController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
