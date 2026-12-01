import { useId, useState } from "react";
import { Link } from "react-router";
import { Bell, CheckCheck, ClipboardList, Package, Sprout } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api, errorMessage, formatDate, formatMoney, query } from "../../lib/api";
import { Badge, type BadgeVariant } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { TaskItem } from "./CareTasks";
import {
  Async,
  EmptyState,
  FilterGroup,
  FormMessage,
  PAGE_SIZE,
  Pager,
  PanelHeading,
  useApi,
  type AppNotification,
  type CareTask,
  type ListMeta,
  type Order,
} from "./shared";

type Counted = { meta: ListMeta };

type StatProps = { label: string; icon: LucideIcon; tab: string; result: { data?: Counted; error?: string }; pick?: (meta: ListMeta) => number };
function StatCard({ label, icon: Icon, tab, result, pick = (meta) => meta.total }: StatProps) {
  const value = result.data ? pick(result.data.meta) : undefined;
  return (
    <Link
      to={`?tab=${tab}`}
      className="surface-card flex items-center gap-4 p-5 transition hover:border-forest-400 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-forest-100 text-forest-700">
        <Icon className="size-5" strokeWidth={1.8} aria-hidden={true} />
      </span>
      <span className="min-w-0">
        <span className="block text-2xl font-semibold text-forest-950">{value ?? (result.error ? "–" : "…")}</span>
        <span className="block text-sm text-text-secondary">{label}</span>
      </span>
    </Link>
  );
}

export function OverviewTab() {
  const plants = useApi<Counted>(`/plants${query({ limit: 1 })}`);
  const tasks = useApi<{ tasks: CareTask[]; meta: ListMeta }>(`/care-tasks${query({ status: "pending", limit: 3 })}`);
  const orders = useApi<Counted>(`/orders${query({ limit: 1 })}`);
  const notifications = useApi<Counted>(`/notifications${query({ unread: true, limit: 1 })}`);
  const failed = [plants, tasks, orders, notifications].filter((result) => result.error && !result.data);

  return (
    <div className="space-y-8">
      <section aria-labelledby="overview-counts" className="space-y-4">
        <h2 id="overview-counts" className="sr-only">
          At a glance
        </h2>
        {failed.length > 0 && (
          <FormMessage error={`Some numbers could not load: ${failed[0].error}`} />
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Plants" icon={Sprout} tab="plants" result={plants} />
          <StatCard label="Care tasks to do" icon={ClipboardList} tab="care" result={tasks} />
          <StatCard label="Orders" icon={Package} tab="orders" result={orders} />
          <StatCard label="Unread notifications" icon={Bell} tab="notifications" result={notifications} pick={(meta) => meta.unreadCount ?? meta.total} />
        </div>
        {failed.length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => failed.forEach((result) => result.reload())}>
            Try again
          </Button>
        )}
      </section>

      <section className="space-y-4">
        <PanelHeading
          title="Next care tasks"
          action={
            <Button to="?tab=care" variant="ghost" size="sm">
              See all tasks
            </Button>
          }
        />
        <Async result={tasks} loadingLabel="Loading care tasks…">
          {({ tasks: list }) =>
            list.length === 0 ? (
              <EmptyState title="Nothing to do right now">
                Add care tasks to a plant in{" "}
                <Link to="?tab=plants" className="font-semibold text-forest-800 hover:underline">
                  My plants
                </Link>{" "}
                and the next three will show here.
              </EmptyState>
            ) : (
              <ul className="space-y-3">
                {list.map((task) => (
                  <TaskItem key={task.id} task={task} showPlant={true} onChanged={tasks.reload} />
                ))}
              </ul>
            )
          }
        </Async>
      </section>
    </div>
  );
}

const ORDER_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  PLACED: { label: "Order recorded", variant: "info" },
  PROCESSING: { label: "Processing", variant: "warning" },
  SHIPPED: { label: "Shipped", variant: "info" },
  DELIVERED: { label: "Delivered", variant: "success" },
  CANCELLED: { label: "Cancelled", variant: "error" },
};
function OrderStatus({ status }: { status: string }) {
  const known = ORDER_STATUS[status] ?? { label: status, variant: "neutral" as const };
  return (
    <Badge variant={known.variant} dot={true}>
      {known.label}
    </Badge>
  );
}

function OrderDetail({ orderId }: { orderId: string }) {
  const result = useApi<{ order: Order }>(`/orders/${orderId}`);
  return (
    <Async result={result} loadingLabel="Loading order details…">
      {({ order }) => (
        <div className="space-y-3 border-t border-divider pt-4">
          <ul className="divide-y divide-divider">
            {(order.items ?? []).map((item) => (
              <li key={item.productId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                <span className="min-w-0 break-words text-forest-950">
                  {item.productName}
                  <span className="text-text-subtle">
                    {" "}
                    × {item.quantity} at {formatMoney(item.unitPriceCents, order.currency)}
                  </span>
                </span>
                <span className="font-semibold text-forest-950">{formatMoney(item.lineTotalCents, order.currency)}</span>
              </li>
            ))}
          </ul>
          <p className="flex justify-between border-t border-divider pt-3 text-sm font-semibold text-forest-950">
            <span>Total</span>
            <span>{formatMoney(order.totalCents, order.currency)}</span>
          </p>
          <p className="text-xs text-text-subtle">No payment has been taken for this order. Placed {formatDate(order.createdAt)}.</p>
        </div>
      )}
    </Async>
  );
}

function OrderRow({ order }: { order: Order }) {
  const detailId = useId();
  const [open, setOpen] = useState(false);
  return (
    <li className="surface-card p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-semibold text-forest-950">{formatMoney(order.totalCents, order.currency)}</p>
            <OrderStatus status={order.status} />
          </div>
          <p className="text-xs text-text-subtle">
            {order.lineCount} {order.lineCount === 1 ? "item" : "items"}, placed {formatDate(order.createdAt)}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen((value) => !value)}>
          {open ? "Hide details" : "View details"}
        </Button>
      </div>
      <div id={detailId} hidden={!open} className="mt-4">
        {open && <OrderDetail orderId={order.id} />}
      </div>
    </li>
  );
}

export function OrdersTab() {
  const [offset, setOffset] = useState(0);
  const result = useApi<{ orders: Order[]; meta: ListMeta }>(`/orders${query({ limit: PAGE_SIZE, offset })}`);
  return (
    <div className="space-y-5">
      <PanelHeading title="Orders" description="Orders you placed from the marketplace. Payment is not taken online yet." />
      <Async result={result} loadingLabel="Loading orders…">
        {({ orders, meta }) =>
          orders.length === 0 ? (
            <EmptyState title="No orders yet">
              <Button to="/marketplace" variant="secondary" size="sm" className="mt-2">
                Browse the marketplace
              </Button>
            </EmptyState>
          ) : (
            <>
              <ul className="space-y-4">
                {orders.map((order) => (
                  <OrderRow key={order.id} order={order} />
                ))}
              </ul>
              <Pager meta={meta} onChange={setOffset} />
            </>
          )
        }
      </Async>
    </div>
  );
}

function NotificationRow({ notification, onChanged }: { notification: AppNotification; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unread = notification.readAt === null;

  async function markRead() {
    setBusy(true);
    setError("");
    try {
      await api(`/notifications/${notification.id}/read`, { method: "PATCH" });
      onChanged();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`rounded-xl border p-4 ${unread ? "border-forest-200 bg-forest-50" : "border-border bg-white"}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-forest-950">
            {unread && <Badge variant="info" dot={true}>New</Badge>}
            <span className="break-words">{notification.title}</span>
          </p>
          <p className="whitespace-pre-line break-words text-sm text-text-secondary">{notification.body}</p>
          <p className="text-xs text-text-subtle">{formatDate(notification.createdAt)}</p>
          {notification.type === "POST_COMMENTED" && (
            <Link to="/community" className="inline-block text-sm font-semibold text-forest-800 hover:underline">
              Open community
            </Link>
          )}
          {notification.orderId && (
            <Link to="?tab=orders" className="inline-block text-sm font-semibold text-forest-800 hover:underline">
              View orders
            </Link>
          )}
        </div>
        {unread && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void markRead()}>
            {busy ? "Marking…" : "Mark as read"}
          </Button>
        )}
      </div>
      {error && (
        <div className="mt-3">
          <FormMessage error={error} />
        </div>
      )}
    </li>
  );
}

export function NotificationsTab() {
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [offset, setOffset] = useState(0);
  const result = useApi<{ notifications: AppNotification[]; meta: ListMeta }>(
    `/notifications${query({ unread: filter === "unread" || undefined, limit: PAGE_SIZE, offset })}`,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ success?: string; error?: string }>({});
  const unreadCount = result.data?.meta.unreadCount ?? 0;

  async function markAll() {
    setBusy(true);
    setMessage({});
    try {
      const { updated } = await api<{ updated: number }>("/notifications/read-all", { method: "POST" });
      setMessage({ success: `Marked ${updated} ${updated === 1 ? "notification" : "notifications"} as read.` });
      setOffset(0);
      result.reload();
    } catch (requestError) {
      setMessage({ error: errorMessage(requestError) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PanelHeading
        title="Notifications"
        description="Updates about your orders and comments on your community posts."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <FilterGroup
              label="Show notifications"
              options={[
                { value: "all", label: "All" },
                { value: "unread", label: `Unread (${unreadCount})` },
              ]}
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setOffset(0);
              }}
            />
            <Button type="button" variant="outline" size="sm" icon={CheckCheck} disabled={busy || unreadCount === 0} onClick={() => void markAll()}>
              Mark all as read
            </Button>
          </div>
        }
      />
      <FormMessage {...message} />
      <Async result={result} loadingLabel="Loading notifications…">
        {({ notifications, meta }) =>
          notifications.length === 0 ? (
            <EmptyState title={filter === "unread" ? "You are all caught up" : "No notifications yet"}>
              You will hear from us here when an order changes or someone comments on your{" "}
              <Link to="/community" className="font-semibold text-forest-800 hover:underline">
                community posts
              </Link>
              .
            </EmptyState>
          ) : (
            <>
              <ul className="space-y-3">
                {notifications.map((notification) => (
                  <NotificationRow key={notification.id} notification={notification} onChanged={result.reload} />
                ))}
              </ul>
              <Pager meta={meta} onChange={setOffset} />
            </>
          )
        }
      </Async>
    </div>
  );
}
