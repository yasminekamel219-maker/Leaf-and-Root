import { Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import type { Prisma } from "../generated/prisma/client.js";
import { paginationShape, requireUuid } from "../common/query.js";
import { PrismaService } from "../prisma/prisma.service.js";

export const listNotificationsQuerySchema = z
  .object({ ...paginationShape, unread: z.enum(["true"]).transform(() => true).optional() })
  .strict();
type ListQuery = z.infer<typeof listNotificationsQuerySchema>;

const select = {
  id: true,
  type: true,
  title: true,
  body: true,
  orderId: true,
  postId: true,
  readAt: true,
  createdAt: true,
} as const;
const NOT_FOUND = "Notification not found";

type Tx = Prisma.TransactionClient;
type NewNotification = Omit<Prisma.NotificationCreateManyInput, "id" | "readAt" | "createdAt">;

/**
 * In-app notifications. Producers call the event methods with the transaction that performs the
 * event, so a notification exists if and only if its event committed. `dedupeKey` + skipDuplicates
 * make a replayed event a no-op. Future delivery channels (email/push) would read from here; none is
 * implemented because no provider or delivery requirement exists (N-1).
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  orderPlaced(tx: Tx, order: { id: string; userId: string }) {
    return this.create(tx, {
      userId: order.userId,
      type: "ORDER_PLACED",
      title: "Order placed",
      body: "We received your order. No payment has been taken.",
      orderId: order.id,
      dedupeKey: `order:${order.id}:placed`,
    });
  }

  /** Statuses only move forward (provisional lifecycle), so one key per reached status is exact. */
  orderStatusChanged(tx: Tx, order: { id: string; userId: string; status: string }) {
    return this.create(tx, {
      userId: order.userId,
      type: "ORDER_STATUS_CHANGED",
      title: "Order update",
      body: `Your order is now ${order.status}.`,
      orderId: order.id,
      dedupeKey: `order:${order.id}:status:${order.status}`,
    });
  }

  /** Notifies the post's author about someone else's comment; commenting on your own post is silent. */
  async postCommented(tx: Tx, event: { commentId: string; postId: string; postAuthorId: string; commenterId: string; commenterName: string }) {
    if (event.postAuthorId === event.commenterId) return;
    await this.create(tx, {
      userId: event.postAuthorId,
      type: "POST_COMMENTED",
      title: "New comment",
      body: `${event.commenterName} commented on your post.`,
      postId: event.postId,
      dedupeKey: `comment:${event.commentId}`,
    });
  }

  async list(userId: string, { limit, offset, unread }: ListQuery) {
    const where: Prisma.NotificationWhereInput = { userId, ...(unread ? { readAt: null } : {}) };
    const [notifications, total, unreadCount] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { notifications, meta: { total, limit, offset, unreadCount } };
  }

  /** Idempotent; keeps the first read time. Someone else's notification is indistinguishable from a missing one. */
  async markRead(userId: string, id: string) {
    await this.prisma.notification.updateMany({
      where: { id: requireUuid(id, NOT_FOUND), userId, readAt: null },
      data: { readAt: new Date() },
    });
    const notification = await this.prisma.notification.findFirst({ where: { id, userId }, select });
    if (!notification) throw new NotFoundException(NOT_FOUND);
    return notification;
  }

  async markAllRead(userId: string) {
    const { count } = await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: count };
  }

  private async create(tx: Tx, data: NewNotification) {
    await tx.notification.createMany({ data: [data], skipDuplicates: true });
  }
}
