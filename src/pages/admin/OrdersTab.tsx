import React, { useState } from "react";
import { X } from "lucide-react";
import { api, formatDate, formatMoney, query } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Badge, type BadgeVariant } from "../../components/ui/Badge";
import {
  DataTable,
  Field,
  FilterBar,
  NoticeLine,
  ORDER_STATUSES,
  Pager,
  ResourceView,
  TabHeader,
  inputClass,
  panelClass,
  useAction,
  useResource,
  type Meta,
  type Order,
  type OrderStatus,
} from "./shared";

/** Mirrors the server's provisional table; the server still enforces it. */
const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PLACED: "Placed",
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

const ACTION_LABEL: Record<OrderStatus, string> = {
  PLACED: "Mark placed",
  PROCESSING: "Start processing",
  SHIPPED: "Mark shipped",
  DELIVERED: "Mark delivered",
  CANCELLED: "Cancel order",
};

const STATUS_BADGE: Record<OrderStatus, BadgeVariant> = {
  PLACED: "info",
  PROCESSING: "warning",
  SHIPPED: "info",
  DELIVERED: "success",
  CANCELLED: "error",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge variant={STATUS_BADGE[status]} dot>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function OrdersTab() {
  const [status, setStatus] = useState<"" | OrderStatus>("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const orders = useResource<{ orders: Order[]; meta: Meta }>(`/admin/orders${query({ status, limit: 20, offset })}`);

  return (
    <div className="space-y-5">
      <TabHeader
        title="Orders"
        description="Orders are recorded without payment. Move each one through its fulfilment steps here; the buyer is notified of every change."
      />
      {selected && (
        <OrderDetail key={selected} id={selected} onClose={() => setSelected(null)} onChanged={orders.reload} />
      )}
      <FilterBar>
        <Field label="Status">
          <select
            className={inputClass}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as "" | OrderStatus);
              setOffset(0);
            }}
          >
            <option value="">All orders</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
      </FilterBar>
      <ResourceView
        resource={orders}
        isEmpty={(data) => data.orders.length === 0}
        empty={status ? "No orders with this status." : "No orders yet."}
      >
        {(data) => (
          <div className="space-y-4">
            <DataTable
              caption="Orders"
              rows={data.orders}
              rowClassName={(o) => (o.id === selected ? "bg-forest-50" : "")}
              columns={[
                {
                  label: "Order",
                  cell: (o) => (
                    <div>
                      <p className="font-mono text-xs text-text-secondary">#{o.id.slice(0, 8)}</p>
                      <p className="text-xs text-text-subtle">{formatDate(o.createdAt)}</p>
                    </div>
                  ),
                },
                {
                  label: "Buyer",
                  cell: (o) => (
                    <div>
                      <p className="font-semibold text-forest-950">{o.user.name}</p>
                      <p className="text-xs text-text-secondary">{o.user.email}</p>
                    </div>
                  ),
                },
                {
                  label: "Total",
                  cell: (o) => (
                    <div>
                      <p>{formatMoney(o.totalCents, o.currency)}</p>
                      <p className="text-xs text-text-subtle">
                        {o.lineCount} {o.lineCount === 1 ? "line" : "lines"}
                      </p>
                    </div>
                  ),
                },
                { label: "Status", cell: (o) => <OrderStatusBadge status={o.status} /> },
                {
                  label: "Details",
                  cell: (o) => (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={o.id === selected}
                      aria-label={`Open order ${o.id.slice(0, 8)} from ${o.user.name}`}
                      onClick={() => setSelected(o.id)}
                    >
                      Open
                    </Button>
                  ),
                },
              ]}
            />
            <Pager meta={data.meta} onPage={setOffset} />
          </div>
        )}
      </ResourceView>
    </div>
  );
}

function OrderDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const order = useResource<{ order: Order }>(`/admin/orders/${id}`);
  const action = useAction();

  const change = async (current: Order, next: OrderStatus) => {
    if (next === "CANCELLED" && !window.confirm("Cancel this order? A cancelled order cannot be reopened.")) return;
    await action.run(
      () => api(`/admin/orders/${current.id}/status`, { method: "PATCH", body: { status: next } }),
      `Order is now ${STATUS_LABEL[next].toLowerCase()}. The buyer has been notified.`,
      {
        INVALID_STATUS_TRANSITION: "That step is no longer allowed for this order. The latest status has been loaded.",
        STATUS_CHANGED: "Someone else changed this order a moment ago. The latest status has been loaded.",
      },
    );
    // Reload after every attempt: on success to show the new state, on 409 to show what changed underneath us.
    order.reload();
    onChanged();
  };

  return (
    <section className={panelClass} aria-label="Order details">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-semibold text-forest-950">Order #{id.slice(0, 8)}</h3>
        <Button type="button" variant="ghost" size="sm" icon={X} onClick={onClose}>
          Close
        </Button>
      </div>
      <NoticeLine notice={action.notice} />
      <ResourceView resource={order}>
        {({ order: o }) => {
          const next = NEXT_STATUSES[o.status];
          return (
            <div className="space-y-5">
              <dl className="grid gap-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-semibold text-text-subtle">Buyer</dt>
                  <dd className="font-semibold text-forest-950">{o.user.name}</dd>
                  <dd className="text-text-secondary [overflow-wrap:anywhere]">{o.user.email}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-text-subtle">Status</dt>
                  <dd className="mt-1">
                    <OrderStatusBadge status={o.status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-text-subtle">Placed</dt>
                  <dd>{formatDate(o.createdAt)}</dd>
                  <dd className="text-xs text-text-subtle">Last change {formatDate(o.updatedAt)}</dd>
                </div>
              </dl>
              <ul className="divide-y divide-divider rounded-xl border border-border">
                {o.items?.map((item) => (
                  <li key={item.productId} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm">
                    <span className="text-forest-950">
                      {item.productName} <span className="text-text-subtle">× {item.quantity}</span>
                    </span>
                    <span className="text-text-secondary">
                      {formatMoney(item.unitPriceCents, o.currency)} each · {formatMoney(item.lineTotalCents, o.currency)}
                    </span>
                  </li>
                ))}
                <li className="flex justify-between px-4 py-3 text-sm font-semibold text-forest-950">
                  <span>Order total (no payment taken)</span>
                  <span>{formatMoney(o.totalCents, o.currency)}</span>
                </li>
              </ul>
              {next.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {next.map((s) => (
                    <Button
                      key={s}
                      type="button"
                      size="sm"
                      variant={s === "CANCELLED" ? "destructive" : "primary"}
                      disabled={action.busy || order.loading}
                      onClick={() => void change(o, s)}
                    >
                      {ACTION_LABEL[s]}
                    </Button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-text-secondary">
                  This order is {STATUS_LABEL[o.status].toLowerCase()}; no further status changes are possible.
                </p>
              )}
            </div>
          );
        }}
      </ResourceView>
    </section>
  );
}
