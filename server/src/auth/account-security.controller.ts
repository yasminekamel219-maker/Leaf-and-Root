import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import {
  ApiBody,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { dateProp, envelopeOf, objectSchema, rejectedResponse, toOpenApiSchema, uuidProp } from "../common/openapi.js";
import { parseBody } from "../common/parse-body.js";
import { Authenticated } from "./auth.decorators.js";
import { PasswordChangeAttempt } from "./auth-rate-limit.js";
import { changePasswordSchema } from "./auth.schemas.js";
import { AuthService } from "./auth.service.js";
import type { AuthenticatedRequest } from "./session-auth.guard.js";
import { clearSessionCookie, setSessionCookie, usesBearer } from "./session-cookie.js";

const sessionSchema = objectSchema({
  id: uuidProp,
  createdAt: dateProp,
  expiresAt: dateProp,
  current: { type: "boolean", description: "The session making this request" },
});

/**
 * Self-service session management and password change. Nothing here can reach another user's
 * sessions, and tokens or token hashes are never returned. Email verification and password reset
 * are deliberately absent until an email provider and policy exist (D1, D2).
 */
@ApiTags("auth")
@Authenticated()
@Controller("auth")
export class AccountSecurityController {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly authService: AuthService,
  ) {}

  @Get("sessions")
  @ApiOperation({ summary: "List your active (unexpired) sessions, newest first" })
  @ApiOkResponse({ schema: envelopeOf("sessions", { type: "array", items: sessionSchema }) })
  async list(@Req() request: AuthenticatedRequest) {
    const { user, sessionId } = request.auth;
    return { data: { sessions: await this.authService.listSessions(user.id, sessionId) } };
  }

  @Delete("sessions/:id")
  @HttpCode(204)
  @ApiOperation({
    summary: "Revoke one of your sessions",
    description: "Revoking the current session logs you out and clears the cookie.",
  })
  @ApiNoContentResponse({ description: "Revoked" })
  @ApiNotFoundResponse({ description: "Not one of your sessions (or malformed id)", schema: rejectedResponse.schema })
  async revoke(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<void> {
    await this.authService.revokeSession(request.auth.user.id, id);
    if (id === request.auth.sessionId) {
      clearSessionCookie(this.adapterHost.httpAdapter, response);
    }
  }

  @Post("sessions/revoke-others")
  @HttpCode(200)
  @ApiOperation({ summary: "Sign out every other device",
    description:
      "Deletes every session of the account and issues this caller a new one (new cookie, or `token` in the " +
      "body for bearer clients), so a copied token of this session dies too.",
  })
  @ApiOkResponse({ schema: envelopeOf("revoked", { type: "integer", minimum: 0 }) })
  async revokeOthers(@Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: unknown) {
    const { revoked, token, expiresAt } = await this.authService.revokeOtherSessions(request.auth.user.id);
    return { data: { revoked, ...this.rotated(request, response, token, expiresAt) } };
  }

  @Post("password")
  @HttpCode(200)
  @PasswordChangeAttempt()
  @ApiOperation({
    summary: "Change your password",
    description:
      "Requires the current password. On success EVERY session is revoked, including this one, and the caller " +
      "gets a fresh session (new cookie, or `token` in the body for bearer clients). Rate-limited like login.",
  })
  @ApiBody({ schema: toOpenApiSchema(changePasswordSchema) })
  @ApiOkResponse({ schema: envelopeOf("revokedSessions", { type: "integer", minimum: 0 }) })
  @ApiForbiddenResponse({ description: "INVALID_CURRENT_PASSWORD", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  @ApiResponse({ status: 429, ...rejectedResponse })
  async changePassword(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: unknown,
  ) {
    const input = parseBody(changePasswordSchema, body);
    const { revokedSessions, token, expiresAt } = await this.authService.changePassword(request.auth.user.id, input);
    return { data: { revokedSessions, ...this.rotated(request, response, token, expiresAt) } };
  }

  /** The caller's session was replaced: browsers get a new cookie, bearer clients the new token. */
  private rotated(request: AuthenticatedRequest, response: unknown, token: string, expiresAt: Date) {
    if (usesBearer(request.headers)) return { token, expiresAt };
    setSessionCookie(this.adapterHost.httpAdapter, response, token, expiresAt);
    return {};
  }
}
