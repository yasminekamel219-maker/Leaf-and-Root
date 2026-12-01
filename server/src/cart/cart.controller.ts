import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from "@nestjs/common";
import {
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Authenticated } from "../auth/auth.decorators.js";
import type { PublicUser } from "../auth/auth.service.js";
import { CurrentUser } from "../auth/session-auth.guard.js";
import { envelopeOf, objectSchema, rejectedResponse, toOpenApiSchema, uuidProp } from "../common/openapi.js";
import { parseBody } from "../common/parse-body.js";
import { addCartItemSchema, CartService, updateCartItemSchema } from "./cart.service.js";

const cartSchema = objectSchema({
  items: {
    type: "array",
    items: objectSchema({
      product: objectSchema({ id: uuidProp, name: { type: "string" }, priceCents: { type: "integer" } }),
      quantity: { type: "integer", minimum: 1, maximum: 99 },
      available: { type: "boolean", description: "false when the product was deactivated; excluded from totals" },
      lineTotalCents: { type: "integer" },
    }),
  },
  currency: { type: "string", example: "USD" },
  itemCount: { type: "integer", description: "Units of available items" },
  subtotalCents: { type: "integer", description: "Server-computed from current prices; available items only" },
  hasUnavailableItems: { type: "boolean" },
});
const cartEnvelope = envelopeOf("cart", cartSchema);

@ApiTags("cart")
@Authenticated()
@Controller("cart")
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  @ApiOperation({ summary: "View your cart with server-computed totals" })
  @ApiOkResponse({ schema: cartEnvelope })
  async get(@CurrentUser() user: PublicUser) {
    return { data: { cart: await this.cart.get(user.id) } };
  }

  @Post("items")
  @HttpCode(200)
  @ApiOperation({
    summary: "Add a product (adds to the existing quantity)",
    description: "Only `productId` and `quantity` are accepted; prices and totals are never taken from the client.",
  })
  @ApiBody({ schema: toOpenApiSchema(addCartItemSchema) })
  @ApiOkResponse({ schema: cartEnvelope })
  @ApiNotFoundResponse({ description: "Product missing or inactive", schema: rejectedResponse.schema })
  @ApiConflictResponse({ description: "CART_QUANTITY_LIMIT or CART_FULL", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async add(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    return { data: { cart: await this.cart.add(user.id, parseBody(addCartItemSchema, body)) } };
  }

  @Patch("items/:productId")
  @ApiOperation({ summary: "Set the quantity of a cart line (1–99)" })
  @ApiBody({ schema: toOpenApiSchema(updateCartItemSchema) })
  @ApiOkResponse({ schema: cartEnvelope })
  @ApiNotFoundResponse({ description: "Product not in your cart", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async update(@CurrentUser() user: PublicUser, @Param("productId") productId: string, @Body() body: unknown) {
    const { quantity } = parseBody(updateCartItemSchema, body);
    return { data: { cart: await this.cart.setQuantity(user.id, productId, quantity) } };
  }

  @Delete("items/:productId")
  @ApiOperation({ summary: "Remove a product from your cart (idempotent)" })
  @ApiOkResponse({ schema: cartEnvelope })
  async remove(@CurrentUser() user: PublicUser, @Param("productId") productId: string) {
    return { data: { cart: await this.cart.remove(user.id, productId) } };
  }
}
