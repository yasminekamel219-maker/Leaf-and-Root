import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { isPrismaError, type PaginationQuery, requireUuid } from "../common/query.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { CommentBody, PostBody } from "./community.schemas.js";

/** Other users only ever see an author's `id` and display `name`; never the email or role. */
const author = { select: { id: true, name: true } } as const;
const commentSelect = { id: true, postId: true, content: true, author, createdAt: true, updatedAt: true } as const;
const POST_NOT_FOUND = "Post not found";

const postSelect = (viewerId: string) =>
  ({
    id: true,
    content: true,
    author,
    createdAt: true,
    updatedAt: true,
    _count: { select: { likes: true, comments: true } },
    likes: { where: { userId: viewerId }, select: { userId: true }, take: 1 },
  }) as const;

type PostRow = Prisma.PostGetPayload<{ select: ReturnType<typeof postSelect> }>;

const toPost = ({ _count, likes, ...post }: PostRow) => ({
  ...post,
  likeCount: _count.likes,
  commentCount: _count.comments,
  likedByMe: likes.length > 0,
});

/**
 * Provisional visibility policy: every authenticated user can read every post and comment; anonymous
 * visitors cannot. Only the author can edit their post. There is no deletion and no moderation yet.
 */
@Injectable()
export class CommunityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async listPosts(viewerId: string, { limit, offset }: PaginationQuery) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: postSelect(viewerId),
      }),
      this.prisma.post.count(),
    ]);
    return { posts: rows.map(toPost), meta: { total, limit, offset } };
  }

  async getPost(viewerId: string, id: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: requireUuid(id, POST_NOT_FOUND) },
      select: postSelect(viewerId),
    });
    if (!post) throw new NotFoundException(POST_NOT_FOUND);
    return toPost(post);
  }

  async createPost(authorId: string, input: PostBody) {
    const post = await this.prisma.post.create({ data: { ...input, authorId }, select: postSelect(authorId) });
    return toPost(post);
  }

  /** Author-only. A missing post is 404; someone else's (visible) post is 403. */
  async updatePost(userId: string, id: string, input: PostBody) {
    const { count } = await this.prisma.post.updateMany({
      where: { id: requireUuid(id, POST_NOT_FOUND), authorId: userId },
      data: input,
    });
    if (count === 0) {
      const exists = await this.prisma.post.findUnique({ where: { id }, select: { id: true } });
      if (!exists) throw new NotFoundException(POST_NOT_FOUND);
      throw new ForbiddenException("Only the author can edit this post");
    }
    return this.getPost(userId, id);
  }

  async listComments(postId: string, { limit, offset }: PaginationQuery) {
    await this.assertPostExists(postId);
    const where = { postId };
    const [comments, total] = await this.prisma.$transaction([
      this.prisma.comment.findMany({
        where,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: commentSelect,
      }),
      this.prisma.comment.count({ where }),
    ]);
    return { comments, meta: { total, limit, offset } };
  }

  /** The post author's notification is written in the same transaction as the comment. */
  async addComment(commenter: { id: string; name: string }, postId: string, input: CommentBody) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { post, ...comment } = await tx.comment.create({
          data: { ...input, authorId: commenter.id, postId: requireUuid(postId, POST_NOT_FOUND) },
          select: { ...commentSelect, post: { select: { authorId: true } } },
        });
        await this.notifications.postCommented(tx, {
          commentId: comment.id,
          postId: comment.postId,
          postAuthorId: post.authorId,
          commenterId: commenter.id,
          commenterName: commenter.name,
        });
        return comment;
      });
    } catch (error) {
      if (isPrismaError(error, "P2003")) throw new NotFoundException(POST_NOT_FOUND);
      throw error;
    }
  }

  /** Idempotent: liking twice keeps exactly one like (composite primary key). */
  async like(userId: string, postId: string): Promise<void> {
    try {
      await this.prisma.postLike.createMany({
        data: [{ userId, postId: requireUuid(postId, POST_NOT_FOUND) }],
        skipDuplicates: true,
      });
    } catch (error) {
      if (isPrismaError(error, "P2003")) throw new NotFoundException(POST_NOT_FOUND);
      throw error;
    }
  }

  /** Idempotent: removing a like that does not exist is still 204, but the post must exist. */
  async unlike(userId: string, postId: string): Promise<void> {
    await this.assertPostExists(postId);
    await this.prisma.postLike.deleteMany({ where: { userId, postId } });
  }

  private async assertPostExists(id: string) {
    const post = await this.prisma.post.findUnique({ where: { id: requireUuid(id, POST_NOT_FOUND) }, select: { id: true } });
    if (!post) throw new NotFoundException(POST_NOT_FOUND);
  }
}
