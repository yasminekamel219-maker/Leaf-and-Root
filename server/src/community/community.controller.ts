import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { ContentWrite } from "../auth/auth-rate-limit.js";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Authenticated } from "../auth/auth.decorators.js";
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
import { commentBodySchema, postBodySchema } from "./community.schemas.js";
import { CommunityService } from "./community.service.js";

const postSchema = objectSchema({
  id: uuidProp,
  content: { type: "string" },
  author: authorOpenApiSchema,
  likeCount: { type: "integer", minimum: 0 },
  commentCount: { type: "integer", minimum: 0 },
  likedByMe: { type: "boolean" },
  createdAt: dateProp,
  updatedAt: dateProp,
});
const commentSchema = objectSchema({
  id: uuidProp,
  postId: uuidProp,
  content: { type: "string" },
  author: authorOpenApiSchema,
  createdAt: dateProp,
  updatedAt: dateProp,
});
const postNotFound = { description: "Post not found (also for a malformed id)", schema: rejectedResponse.schema };

/** Provisional policy: authenticated users read everything; authors edit their own posts; no deletion. */
@ApiTags("community")
@Authenticated()
@Controller("community/posts")
export class CommunityController {
  constructor(private readonly community: CommunityService) {}

  @Get()
  @ApiOperation({ summary: "List posts from all users (newest first)" })
  @ApiOkResponse({ schema: listEnvelopeOf("posts", postSchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@CurrentUser() user: PublicUser, @Query() query: unknown) {
    const { posts, meta } = await this.community.listPosts(user.id, parseQuery(paginationQuerySchema, query));
    return { data: { posts }, meta };
  }

  @Post()
  @ContentWrite()
  @ApiOperation({ summary: "Create a post as the authenticated user" })
  @ApiBody({ schema: toOpenApiSchema(postBodySchema) })
  @ApiCreatedResponse({ schema: envelopeOf("post", postSchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async create(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    return { data: { post: await this.community.createPost(user.id, parseBody(postBodySchema, body)) } };
  }

  @Get(":id")
  @ApiOperation({ summary: "View a post" })
  @ApiOkResponse({ schema: envelopeOf("post", postSchema) })
  @ApiNotFoundResponse(postNotFound)
  async detail(@CurrentUser() user: PublicUser, @Param("id") id: string) {
    return { data: { post: await this.community.getPost(user.id, id) } };
  }

  @Patch(":id")
  @ApiOperation({ summary: "Edit your own post" })
  @ApiBody({ schema: toOpenApiSchema(postBodySchema) })
  @ApiOkResponse({ schema: envelopeOf("post", postSchema) })
  @ApiForbiddenResponse({ description: "Not the author", schema: rejectedResponse.schema })
  @ApiNotFoundResponse(postNotFound)
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async update(@CurrentUser() user: PublicUser, @Param("id") id: string, @Body() body: unknown) {
    return { data: { post: await this.community.updatePost(user.id, id, parseBody(postBodySchema, body)) } };
  }

  @Get(":id/comments")
  @ApiOperation({ summary: "List a post's comments (oldest first)" })
  @ApiOkResponse({ schema: listEnvelopeOf("comments", commentSchema) })
  @ApiNotFoundResponse(postNotFound)
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async comments(@Param("id") id: string, @Query() query: unknown) {
    const { comments, meta } = await this.community.listComments(id, parseQuery(paginationQuerySchema, query));
    return { data: { comments }, meta };
  }

  @Post(":id/comments")
  @ContentWrite()
  @ApiOperation({ summary: "Comment on a post" })
  @ApiBody({ schema: toOpenApiSchema(commentBodySchema) })
  @ApiCreatedResponse({ schema: envelopeOf("comment", commentSchema) })
  @ApiNotFoundResponse(postNotFound)
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async comment(@CurrentUser() user: PublicUser, @Param("id") id: string, @Body() body: unknown) {
    return { data: { comment: await this.community.addComment(user, id, parseBody(commentBodySchema, body)) } };
  }

  @Put(":id/like")
  @HttpCode(204)
  @ApiOperation({ summary: "Like a post (provisional interaction; idempotent)" })
  @ApiNoContentResponse({ description: "Liked (or already liked)" })
  @ApiNotFoundResponse(postNotFound)
  async like(@CurrentUser() user: PublicUser, @Param("id") id: string) {
    await this.community.like(user.id, id);
  }

  @Delete(":id/like")
  @HttpCode(204)
  @ApiOperation({ summary: "Remove your like (idempotent)" })
  @ApiNoContentResponse({ description: "Not liked any more" })
  @ApiNotFoundResponse(postNotFound)
  async unlike(@CurrentUser() user: PublicUser, @Param("id") id: string) {
    await this.community.unlike(user.id, id);
  }
}
