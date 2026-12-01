import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ContentWrite } from "../auth/auth-rate-limit.js";
import {
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { AdminOnly, Authenticated } from "../auth/auth.decorators.js";
import type { PublicUser } from "../auth/auth.service.js";
import { CurrentUser } from "../auth/session-auth.guard.js";
import {
  dateProp,
  envelopeOf,
  listEnvelopeOf,
  objectSchema,
  rejectedResponse,
  toOpenApiSchema,
  uuidProp,
} from "../common/openapi.js";
import { parseBody, parseQuery } from "../common/parse-body.js";
import {
  adminListOrdersQuerySchema,
  createOrderSchema,
  listOrdersQuerySchema,
  ORDER_STATUSES,
  updateOrderStatusSchema,
} from "./order-status.js";
import { OrdersService } from "./orders.service.js";

const summaryFields = {
  id: uuidProp,
  status: { type: "string", enum: [...ORDER_STATUSES], description: "Provisional lifecycle; never implies payment" },
  currency: { type: "string", example: "USD" },
  totalCents: { type: "integer", description: "Server-computed sum of line totals" },
  lineCount: { type: "integer" },
  createdAt: dateProp,
  updatedAt: dateProp,
};
const itemsProp = {
  type: "array",
  items: objectSchema({
    productId: uuidProp,
    productName: { type: "string", description: "Snapshot at order time" },
    unitPriceCents: { type: "integer", description: "Snapshot at order time" },
    quantity: { type: "integer" },
    lineTotalCents: { type: "integer" },
  }),
};
const buyerProp = objectSchema({ id: uuidProp, name: { type: "string" }, email: { type: "string" } });
const orderSummary = objectSchema(summaryFields);
const orderDetail = objectSchema({ ...summaryFields, items: itemsProp });
const adminSummary = objectSchema({ ...summaryFields, user: buyerProp });
const adminDetail = objectSchema({ ...summaryFields, items: itemsProp, user: buyerProp });
const notFound = { description: "Order not found (also someone else's order or a malformed id)", schema: rejectedResponse.schema };

@ApiTags("orders")
@Authenticated()
@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @ContentWrite()
  @ApiOperation({
    summary: "Place an order from your cart (no payment is taken)",
    description:
      "Body must be empty (`{}`) or omitted. Items, unit prices and totals are taken from your cart and the " +
      "current catalogue; the cart is emptied in the same transaction. The order starts as PLACED, which does not mean paid.",
  })
  @ApiBody({ required: false, schema: toOpenApiSchema(createOrderSchema) })
  @ApiCreatedResponse({ schema: envelopeOf("order", orderDetail) })
  @ApiConflictResponse({ description: "CART_EMPTY or PRODUCT_UNAVAILABLE (cart left unchanged)", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async create(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    parseBody(createOrderSchema, body ?? {});
    return { data: { order: await this.orders.checkout(user.id) } };
  }

  @Get()
  @ApiOperation({ summary: "List your orders (newest first)" })
  @ApiOkResponse({ schema: listEnvelopeOf("orders", orderSummary) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@CurrentUser() user: PublicUser, @Query() query: unknown) {
    const { orders, meta } = await this.orders.listOwn(user.id, parseQuery(listOrdersQuerySchema, query));
    return { data: { orders }, meta };
  }

  @Get(":id")
  @ApiOperation({ summary: "View one of your orders and track its status" })
  @ApiOkResponse({ schema: envelopeOf("order", orderDetail) })
  @ApiNotFoundResponse(notFound)
  async detail(@CurrentUser() user: PublicUser, @Param("id") id: string) {
    return { data: { order: await this.orders.getOwn(user.id, id) } };
  }
}

@ApiTags("admin: orders")
@AdminOnly()
@Controller("admin/orders")
export class OrdersAdminController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: "List all orders (filter by status or user)" })
  @ApiOkResponse({ schema: listEnvelopeOf("orders", adminSummary) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@Query() query: unknown) {
    const { orders, meta } = await this.orders.listAll(parseQuery(adminListOrdersQuerySchema, query));
    return { data: { orders }, meta };
  }

  @Get(":id")
  @ApiOperation({ summary: "View any order with its buyer" })
  @ApiOkResponse({ schema: envelopeOf("order", adminDetail) })
  @ApiNotFoundResponse(notFound)
  async detail(@Param("id") id: string) {
    return { data: { order: await this.orders.getAny(id) } };
  }

  @Patch(":id/status")
  @ApiOperation({
    summary: "Change an order's status (provisional transitions)",
    description:
      "PLACED→PROCESSING|CANCELLED, PROCESSING→SHIPPED|CANCELLED, SHIPPED→DELIVERED. Anything else is 409 " +
      "INVALID_STATUS_TRANSITION. These rules are provisional (OR-1).",
  })
  @ApiBody({ schema: toOpenApiSchema(updateOrderStatusSchema) })
  @ApiOkResponse({ schema: envelopeOf("order", adminDetail) })
  @ApiNotFoundResponse(notFound)
  @ApiConflictResponse({ description: "INVALID_STATUS_TRANSITION or STATUS_CHANGED", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async updateStatus(@CurrentUser() admin: PublicUser, @Param("id") id: string, @Body() body: unknown) {
    const { status } = parseBody(updateOrderStatusSchema, body);
    return { data: { order: await this.orders.updateStatus(admin.id, id, status) } };
  }
}
