import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiHeader,
  type ApiHeaderOptions,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import type { Request } from "express";
import { parseBody } from "../common/parse-body.js";
import {
  bearerEnvelopeOpenApiSchema,
  errorOpenApiSchema,
  type OpenApiSchema,
  toOpenApiSchema,
  userEnvelopeOpenApiSchema,
} from "../common/openapi.js";
import { loginSchema, registerSchema } from "./auth.schemas.js";
import { AuthAttempt } from "./auth-rate-limit.js";
import { AuthService, type PublicUser } from "./auth.service.js";
import {
  CurrentUser,
  extractSessionToken,
  SESSION_COOKIE,
  SessionAuthGuard,
  sessionCookieName,
} from "./session-auth.guard.js";
import { clearSessionCookie, setSessionCookie } from "./session-cookie.js";
import { RlsExempt } from "../prisma/rls.interceptor.js";

const transportHeader: ApiHeaderOptions = {
  name: "X-Auth-Transport",
  required: false,
  description:
    "Send `bearer` (native/mobile clients) to receive the session token in the response body " +
    "instead of an HTTP-only cookie. Browsers should omit it.",
  schema: { type: "string", enum: ["bearer"] },
};

const rejectedSchema = { description: "Error", schema: errorOpenApiSchema };
const successSchema: OpenApiSchema = {
  oneOf: [userEnvelopeOpenApiSchema, bearerEnvelopeOpenApiSchema],
};

type SessionResult = { user: PublicUser; token: string; expiresAt: Date };

@ApiTags("auth")
// Register/login create sessions before a user is known, and logout works from the token alone.
@RlsExempt()
@Controller("auth")
export class AuthController {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly authService: AuthService,
  ) {}

  @Post("register")
  @AuthAttempt()
  @ApiOperation({ summary: "Create an account and start a session" })
  @ApiHeader(transportHeader)
  @ApiBody({ schema: toOpenApiSchema(registerSchema) })
  @ApiCreatedResponse({ schema: successSchema })
  @ApiConflictResponse(rejectedSchema)
  @ApiUnprocessableEntityResponse(rejectedSchema)
  @ApiResponse({ status: 429, ...rejectedSchema })
  async register(
    @Body() body: unknown,
    @Headers("x-auth-transport") transport: string | undefined,
    @Res({ passthrough: true }) response: unknown,
  ) {
    const result = await this.authService.register(parseBody(registerSchema, body));
    return this.sessionResponse(result, transport, response);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @AuthAttempt()
  @ApiOperation({ summary: "Verify credentials and start a session" })
  @ApiHeader(transportHeader)
  @ApiBody({ schema: toOpenApiSchema(loginSchema) })
  @ApiOkResponse({ schema: successSchema })
  @ApiUnauthorizedResponse(rejectedSchema)
  @ApiUnprocessableEntityResponse(rejectedSchema)
  @ApiResponse({ status: 429, ...rejectedSchema })
  async login(
    @Body() body: unknown,
    @Headers("x-auth-transport") transport: string | undefined,
    @Res({ passthrough: true }) response: unknown,
  ) {
    const result = await this.authService.login(parseBody(loginSchema, body));
    return this.sessionResponse(result, transport, response);
  }

  @Get("session")
  @ApiOperation({
    summary: "Who is signed in (never 401)",
    description:
      "For web clients restoring state on page load: `user` is null for anonymous visitors, and `isAdmin` " +
      "tells the UI whether to show admin navigation. The server still re-checks the role on every admin call.",
  })
  @ApiCookieAuth(SESSION_COOKIE)
  @ApiOkResponse({ description: "{ data: { user: User | null, isAdmin: boolean } }" })
  async session(@Req() request: Request) {
    return { data: await this.authService.describeSession(extractSessionToken(request, sessionCookieName())) };
  }

  @Get("me")
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: "Return the authenticated user" })
  @ApiCookieAuth(SESSION_COOKIE)
  @ApiBearerAuth()
  @ApiOkResponse({ schema: userEnvelopeOpenApiSchema })
  @ApiUnauthorizedResponse(rejectedSchema)
  me(@CurrentUser() user: PublicUser) {
    return { data: { user } };
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "End the current session",
    description:
      "Deletes the server-side session so the token stops working immediately. Idempotent: " +
      "always 204, even when no valid session was supplied.",
  })
  @ApiCookieAuth(SESSION_COOKIE)
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: "Session ended" })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<void> {
    await this.authService.logout(extractSessionToken(request, sessionCookieName()));
    clearSessionCookie(this.adapterHost.httpAdapter, response);
  }

  private sessionResponse(
    { user, token, expiresAt }: SessionResult,
    transport: string | undefined,
    response: unknown,
  ) {
    if (transport?.toLowerCase() === "bearer") {
      return { data: { user, token, expiresAt } };
    }
    setSessionCookie(this.adapterHost.httpAdapter, response, token, expiresAt);
    return { data: { user } };
  }
}
