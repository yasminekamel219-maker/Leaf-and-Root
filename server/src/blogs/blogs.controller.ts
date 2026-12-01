import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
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
import { AdminOnly } from "../auth/auth.decorators.js";
import type { PublicUser } from "../auth/auth.service.js";
import { CurrentUser } from "../auth/session-auth.guard.js";
import {
  authorOpenApiSchema,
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
import { adminListBlogsQuerySchema, createBlogSchema, updateBlogSchema } from "./blogs.schemas.js";
import { BlogsService } from "./blogs.service.js";

const summaryFields = {
  id: uuidProp,
  slug: { type: "string" },
  title: { type: "string" },
  publishedAt: { ...dateProp, nullable: true },
  author: authorOpenApiSchema,
  createdAt: dateProp,
  updatedAt: dateProp,
};
const status = { type: "string", enum: ["DRAFT", "PUBLISHED"] };
const content = { type: "string" };
const publicSummary = objectSchema(summaryFields);
const publicFull = objectSchema({ ...summaryFields, content });
const adminSummary = objectSchema({ ...summaryFields, status });
const adminFull = objectSchema({ ...summaryFields, status, content });
const notFound = { description: "Not found", schema: rejectedResponse.schema };

@ApiTags("blogs")
@Controller("blogs")
export class BlogsController {
  constructor(private readonly blogs: BlogsService) {}

  @Get()
  @ApiOperation({ summary: "List published articles (newest first, without content)" })
  @ApiOkResponse({ schema: listEnvelopeOf("posts", publicSummary) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@Query() query: unknown) {
    const { posts, meta } = await this.blogs.listPublished(parseQuery(paginationQuerySchema, query));
    return { data: { posts }, meta };
  }

  @Get(":slug")
  @ApiOperation({ summary: "Read a published article", description: "Drafts answer 404 like a missing slug." })
  @ApiOkResponse({ schema: envelopeOf("post", publicFull) })
  @ApiNotFoundResponse(notFound)
  async detail(@Param("slug") slug: string) {
    return { data: { post: await this.blogs.getPublished(slug) } };
  }
}

@ApiTags("admin: blogs")
@AdminOnly()
@Controller("admin/blogs")
export class BlogsAdminController {
  constructor(private readonly blogs: BlogsService) {}

  @Get()
  @ApiOperation({ summary: "List all articles, drafts included (most recently updated first)" })
  @ApiOkResponse({ schema: listEnvelopeOf("posts", adminSummary) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@Query() query: unknown) {
    const { posts, meta } = await this.blogs.listAll(parseQuery(adminListBlogsQuerySchema, query));
    return { data: { posts }, meta };
  }

  @Get(":id")
  @ApiOperation({ summary: "View any article by id" })
  @ApiOkResponse({ schema: envelopeOf("post", adminFull) })
  @ApiNotFoundResponse(notFound)
  async detail(@Param("id") id: string) {
    return { data: { post: await this.blogs.get(id) } };
  }

  @Post()
  @ApiOperation({ summary: "Create an article (DRAFT unless `status: PUBLISHED`)" })
  @ApiBody({ schema: toOpenApiSchema(createBlogSchema) })
  @ApiCreatedResponse({ schema: envelopeOf("post", adminFull) })
  @ApiConflictResponse({ description: "SLUG_TAKEN", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async create(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    return { data: { post: await this.blogs.create(user.id, parseBody(createBlogSchema, body)) } };
  }

  @Patch(":id")
  @ApiOperation({ summary: "Edit, publish or unpublish an article" })
  @ApiBody({ schema: toOpenApiSchema(updateBlogSchema) })
  @ApiOkResponse({ schema: envelopeOf("post", adminFull) })
  @ApiNotFoundResponse(notFound)
  @ApiConflictResponse({ description: "SLUG_TAKEN", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async update(@CurrentUser() admin: PublicUser, @Param("id") id: string, @Body() body: unknown) {
    return { data: { post: await this.blogs.update(admin.id, id, parseBody(updateBlogSchema, body)) } };
  }
}
