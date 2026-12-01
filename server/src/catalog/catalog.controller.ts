import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import {
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { AdminOnly } from "../auth/auth.decorators.js";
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
import { paginationQuerySchema } from "../common/query.js";
import {
  adminListProductsQuerySchema,
  createCategorySchema,
  createProductSchema,
  listProductsQuerySchema,
  updateCategorySchema,
  updateProductSchema,
} from "./catalog.schemas.js";
import { CatalogService } from "./catalog.service.js";

const nullableString = { type: "string", nullable: true };
const categorySchema = objectSchema({
  id: uuidProp,
  name: { type: "string" },
  description: nullableString,
  createdAt: dateProp,
  updatedAt: dateProp,
});
const productFields = {
  id: uuidProp,
  name: { type: "string" },
  description: nullableString,
  priceCents: { type: "integer", minimum: 1, description: "Minor units (cents) of `currency`" },
  currency: { type: "string", example: "USD", description: "Single provisional store currency" },
  category: { ...objectSchema({ id: uuidProp, name: { type: "string" } }), nullable: true },
  createdAt: dateProp,
  updatedAt: dateProp,
};
const publicProductSchema = objectSchema(productFields);
const adminProductSchema = objectSchema({ ...productFields, isActive: { type: "boolean" } });
const notFound = (what: string) => ({ description: `${what} not found (also for a malformed id)`, schema: rejectedResponse.schema });

/** Public, read-only catalogue. Only active products are visible. */
@ApiTags("catalog")
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get("categories")
  @ApiOperation({ summary: "List categories (alphabetical)" })
  @ApiOkResponse({ schema: listEnvelopeOf("categories", categorySchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async listCategories(@Query() query: unknown) {
    const { categories, meta } = await this.catalog.listCategories(parseQuery(paginationQuerySchema, query));
    return { data: { categories }, meta };
  }

  @Get("categories/:id")
  @ApiOperation({ summary: "View one category" })
  @ApiOkResponse({ schema: envelopeOf("category", categorySchema) })
  @ApiNotFoundResponse(notFound("Category"))
  async category(@Param("id") id: string) {
    return { data: { category: await this.catalog.getCategory(id) } };
  }

  @Get("products")
  @ApiOperation({
    summary: "Browse active products (newest first)",
    description: "Filter by `categoryId`; `q` is a case-insensitive name search.",
  })
  @ApiOkResponse({ schema: listEnvelopeOf("products", publicProductSchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async listProducts(@Query() query: unknown) {
    const { products, meta } = await this.catalog.listPublicProducts(parseQuery(listProductsQuerySchema, query));
    return { data: { products }, meta };
  }

  @Get("products/:id")
  @ApiOperation({ summary: "View an active product" })
  @ApiOkResponse({ schema: envelopeOf("product", publicProductSchema) })
  @ApiNotFoundResponse(notFound("Product (or inactive product)"))
  async product(@Param("id") id: string) {
    return { data: { product: await this.catalog.getPublicProduct(id) } };
  }
}

@ApiTags("admin: catalog")
@AdminOnly()
@Controller("admin")
export class CatalogAdminController {
  constructor(private readonly catalog: CatalogService) {}

  @Post("categories")
  @ApiOperation({ summary: "Create a category" })
  @ApiBody({ schema: toOpenApiSchema(createCategorySchema) })
  @ApiCreatedResponse({ schema: envelopeOf("category", categorySchema) })
  @ApiConflictResponse({ description: "CATEGORY_NAME_TAKEN", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async createCategory(@CurrentUser() admin: PublicUser, @Body() body: unknown) {
    return { data: { category: await this.catalog.createCategory(admin.id, parseBody(createCategorySchema, body)) } };
  }

  @Patch("categories/:id")
  @ApiOperation({ summary: "Edit a category" })
  @ApiBody({ schema: toOpenApiSchema(updateCategorySchema) })
  @ApiOkResponse({ schema: envelopeOf("category", categorySchema) })
  @ApiNotFoundResponse(notFound("Category"))
  @ApiConflictResponse({ description: "CATEGORY_NAME_TAKEN", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async updateCategory(@CurrentUser() admin: PublicUser, @Param("id") id: string, @Body() body: unknown) {
    return { data: { category: await this.catalog.updateCategory(admin.id, id, parseBody(updateCategorySchema, body)) } };
  }

  @Delete("categories/:id")
  @HttpCode(204)
  @ApiOperation({
    summary: "Delete an unused category",
    description: "Rejected with 409 CATEGORY_IN_USE while any product references it; products are never deleted.",
  })
  @ApiNoContentResponse({ description: "Deleted" })
  @ApiNotFoundResponse(notFound("Category"))
  @ApiConflictResponse({ description: "CATEGORY_IN_USE", schema: rejectedResponse.schema })
  async deleteCategory(@CurrentUser() admin: PublicUser, @Param("id") id: string) {
    await this.catalog.deleteCategory(admin.id, id);
  }

  @Get("products")
  @ApiOperation({ summary: "List all products, including inactive ones" })
  @ApiOkResponse({ schema: listEnvelopeOf("products", adminProductSchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async listProducts(@Query() query: unknown) {
    const { products, meta } = await this.catalog.listAdminProducts(parseQuery(adminListProductsQuerySchema, query));
    return { data: { products }, meta };
  }

  @Get("products/:id")
  @ApiOperation({ summary: "View any product, including inactive ones" })
  @ApiOkResponse({ schema: envelopeOf("product", adminProductSchema) })
  @ApiNotFoundResponse(notFound("Product"))
  async product(@Param("id") id: string) {
    return { data: { product: await this.catalog.getAdminProduct(id) } };
  }

  @Post("products")
  @ApiOperation({ summary: "Create a product", description: "`priceCents` is an integer in minor units." })
  @ApiBody({ schema: toOpenApiSchema(createProductSchema) })
  @ApiCreatedResponse({ schema: envelopeOf("product", adminProductSchema) })
  @ApiUnprocessableEntityResponse({ description: "VALIDATION_ERROR or UNKNOWN_CATEGORY", schema: rejectedResponse.schema })
  async createProduct(@CurrentUser() admin: PublicUser, @Body() body: unknown) {
    return { data: { product: await this.catalog.createProduct(admin.id, parseBody(createProductSchema, body)) } };
  }

  @Patch("products/:id")
  @ApiOperation({ summary: "Edit a product (set `isActive: false` to withdraw it)" })
  @ApiBody({ schema: toOpenApiSchema(updateProductSchema) })
  @ApiOkResponse({ schema: envelopeOf("product", adminProductSchema) })
  @ApiNotFoundResponse(notFound("Product"))
  @ApiUnprocessableEntityResponse({ description: "VALIDATION_ERROR or UNKNOWN_CATEGORY", schema: rejectedResponse.schema })
  async updateProduct(@CurrentUser() admin: PublicUser, @Param("id") id: string, @Body() body: unknown) {
    return { data: { product: await this.catalog.updateProduct(admin.id, id, parseBody(updateProductSchema, body)) } };
  }

  @Delete("products/:id")
  @HttpCode(204)
  @ApiOperation({
    summary: "Delete a never-ordered product",
    description: "409 PRODUCT_IN_USE if any order references it; deactivate it instead.",
  })
  @ApiNoContentResponse({ description: "Deleted" })
  @ApiNotFoundResponse(notFound("Product"))
  @ApiConflictResponse({ description: "PRODUCT_IN_USE", schema: rejectedResponse.schema })
  async deleteProduct(@CurrentUser() admin: PublicUser, @Param("id") id: string) {
    await this.catalog.deleteProduct(admin.id, id);
  }
}
