import { applyDecorators, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiCookieAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { rejectedResponse } from "../common/openapi.js";
import { AdminGuard } from "./admin.guard.js";
import { SESSION_COOKIE, SessionAuthGuard } from "./session-auth.guard.js";

/** Requires a valid session (cookie or bearer); 401 otherwise. */
export const Authenticated = () =>
  applyDecorators(
    UseGuards(SessionAuthGuard),
    ApiCookieAuth(SESSION_COOKIE),
    ApiBearerAuth(),
    ApiUnauthorizedResponse(rejectedResponse),
  );

/** Requires a valid session (401) belonging to a user whose stored role is ADMIN (403). */
export const AdminOnly = () =>
  applyDecorators(
    UseGuards(SessionAuthGuard, AdminGuard),
    ApiCookieAuth(SESSION_COOKIE),
    ApiBearerAuth(),
    ApiUnauthorizedResponse(rejectedResponse),
    ApiForbiddenResponse({ description: "Authenticated but not an administrator", schema: rejectedResponse.schema }),
  );
