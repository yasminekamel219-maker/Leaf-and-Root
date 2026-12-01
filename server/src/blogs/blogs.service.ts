import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { isPrismaError, type PaginationQuery, requireUuid } from "../common/query.js";
import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AdminListBlogsQuery, CreateBlogInput, UpdateBlogInput } from "./blogs.schemas.js";

/** Author is exposed as `{ id, name }` only — never the email. */
const summarySelect = {
  id: true,
  slug: true,
  title: true,
  status: true,
  publishedAt: true,
  author: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
} as const;
const fullSelect = { ...summarySelect, content: true } as const;

const NOT_FOUND = "Blog post not found";

/**
 * Provisional publishing rules: a post is DRAFT or PUBLISHED; `publishedAt` is set when it becomes
 * PUBLISHED and cleared when it returns to DRAFT (a DB CHECK keeps the two consistent). Only
 * PUBLISHED posts are ever visible to the public; a draft answers 404 exactly like a missing slug.
 */
@Injectable()
export class BlogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listPublished({ limit, offset }: PaginationQuery) {
    const where = { status: "PUBLISHED" } as const;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.blogPost.findMany({
        where,
        orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: summarySelect,
      }),
      this.prisma.blogPost.count({ where }),
    ]);
    return { posts: rows.map(({ status: _, ...post }) => post), meta: { total, limit, offset } };
  }

  async getPublished(slug: string) {
    const post = await this.prisma.blogPost.findFirst({ where: { slug, status: "PUBLISHED" }, select: fullSelect });
    if (!post) throw new NotFoundException(NOT_FOUND);
    const { status: _, ...rest } = post;
    return rest;
  }

  async listAll({ limit, offset, status }: AdminListBlogsQuery) {
    const where: Prisma.BlogPostWhereInput = { status };
    const [posts, total] = await this.prisma.$transaction([
      this.prisma.blogPost.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: summarySelect,
      }),
      this.prisma.blogPost.count({ where }),
    ]);
    return { posts, meta: { total, limit, offset } };
  }

  async get(id: string) {
    const post = await this.prisma.blogPost.findUnique({ where: { id: requireUuid(id, NOT_FOUND) }, select: fullSelect });
    if (!post) throw new NotFoundException(NOT_FOUND);
    return post;
  }

  create(authorId: string, input: CreateBlogInput) {
    const publishedAt = input.status === "PUBLISHED" ? new Date() : null;
    return this.write(() =>
      this.prisma.$transaction(async (tx) => {
        const post = await tx.blogPost.create({ data: { ...input, publishedAt, authorId }, select: fullSelect });
        await this.audit.record(tx, {
          actorId: authorId,
          action: "blog.create",
          entityType: "BlogPost",
          entityId: post.id,
          metadata: { slug: post.slug, status: post.status },
        });
        return post;
      }),
    );
  }

  async update(actorId: string, id: string, input: UpdateBlogInput) {
    const current = await this.get(id);
    const publishedAt =
      input.status === undefined || input.status === current.status
        ? undefined
        : input.status === "PUBLISHED"
          ? new Date()
          : null;
    return this.write(() =>
      this.prisma.$transaction(async (tx) => {
        const post = await tx.blogPost.update({ where: { id: current.id }, data: { ...input, publishedAt }, select: fullSelect });
        // Field names only: article bodies can be long and are already stored on the post itself.
        await this.audit.record(tx, {
          actorId,
          action: "blog.update",
          entityType: "BlogPost",
          entityId: post.id,
          metadata: { fields: Object.keys(input), statusFrom: current.status, statusTo: post.status },
        });
        return post;
      }),
    );
  }

  private async write<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isPrismaError(error, "P2025")) throw new NotFoundException(NOT_FOUND);
      if (isPrismaError(error, "P2002")) {
        throw new ConflictException({ code: "SLUG_TAKEN", message: "Another blog post already uses this slug" });
      }
      throw error;
    }
  }
}
