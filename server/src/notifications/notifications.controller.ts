import { Controller, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { Authenticated } from "../auth/auth.decorators.js";
import type { PublicUser } from "../auth/auth.service.js";
import { CurrentUser } from "../auth/session-auth.guard.js";
import { dateProp, envelopeOf, listEnvelopeOf, objectSchema, rejectedResponse, uuidProp } from "../common/openapi.js";
import { parseQuery } from "../common/parse-body.js";
import { listNotificationsQuerySchema, NotificationsService } from "./notifications.service.js";

const notificationSchema = objectSchema({
  id: uuidProp,
  type: { type: "string", enum: ["ORDER_PLACED", "ORDER_STATUS_CHANGED", "POST_COMMENTED"] },
  title: { type: "string" },
  body: { type: "string" },
  orderId: { ...uuidProp, nullable: true },
  postId: { ...uuidProp, nullable: true },
  readAt: { ...dateProp, nullable: true },
  createdAt: dateProp,
});

@ApiTags("notifications")
@Authenticated()
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: "List your notifications (newest first); `unread=true` for unread only" })
  @ApiOkResponse({ schema: listEnvelopeOf("notifications", notificationSchema, { unreadCount: { type: "integer", minimum: 0 } }) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@CurrentUser() user: PublicUser, @Query() query: unknown) {
    const { notifications, meta } = await this.notifications.list(user.id, parseQuery(listNotificationsQuerySchema, query));
    return { data: { notifications }, meta };
  }

  @Patch(":id/read")
  @ApiOperation({ summary: "Mark one of your notifications as read (idempotent)" })
  @ApiOkResponse({ schema: envelopeOf("notification", notificationSchema) })
  @ApiNotFoundResponse({ description: "Missing, someone else's, or malformed id", schema: rejectedResponse.schema })
  async read(@CurrentUser() user: PublicUser, @Param("id") id: string) {
    return { data: { notification: await this.notifications.markRead(user.id, id) } };
  }

  @Post("read-all")
  @HttpCode(200)
  @ApiOperation({ summary: "Mark all your notifications as read" })
  @ApiOkResponse({ schema: envelopeOf("updated", { type: "integer", minimum: 0 }) })
  async readAll(@CurrentUser() user: PublicUser) {
    return { data: await this.notifications.markAllRead(user.id) };
  }
}
