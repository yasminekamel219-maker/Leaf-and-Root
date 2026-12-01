import React, { useState } from "react";
import { Search } from "lucide-react";
import { formatDate, query } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import {
  DataTable,
  Field,
  FilterBar,
  Pager,
  ResourceView,
  TabHeader,
  inputClass,
  useResource,
  type FormEvent,
  type Meta,
} from "./shared";

type AdminUser = { id: string; email: string; name: string; role: string; createdAt: string; updatedAt: string };
type AuditLog = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string };
};

export function UsersTab() {
  const [offset, setOffset] = useState(0);
  const users = useResource<{ users: AdminUser[]; meta: Meta }>(`/admin/users${query({ limit: 20, offset })}`);
  return (
    <div className="space-y-5">
      <TabHeader
        title="Users"
        description="Everyone with an account, newest first. Roles cannot be changed from the dashboard."
      />
      <ResourceView resource={users} isEmpty={(data) => data.users.length === 0} empty="No users yet.">
        {(data) => (
          <div className="space-y-4">
            <DataTable
              caption="Users"
              rows={data.users}
              columns={[
                { label: "Name", cell: (u) => <span className="font-semibold text-forest-950">{u.name}</span> },
                { label: "Email", cell: (u) => u.email, className: "text-text-secondary" },
                {
                  label: "Role",
                  cell: (u) => (
                    <Badge variant={u.role === "ADMIN" ? "info" : "neutral"}>
                      {u.role === "ADMIN" ? "Administrator" : "Customer"}
                    </Badge>
                  ),
                },
                { label: "Joined", cell: (u) => formatDate(u.createdAt), className: "text-text-secondary" },
              ]}
            />
            <Pager meta={data.meta} onPage={setOffset} />
          </div>
        )}
      </ResourceView>
    </div>
  );
}

const ENTITY_TYPES = ["Product", "Category", "BlogPost", "Order"];

/** `{ fields: ["name","price"], statusFrom: "DRAFT" }` → `fields: name, price; statusFrom: DRAFT`. */
export function formatMetadata(metadata: Record<string, unknown> | null): string {
  if (!metadata) return "—";
  const text = Object.entries(metadata)
    .map(([key, value]) => {
      const shown = Array.isArray(value)
        ? value.join(", ")
        : value !== null && typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
      return `${key}: ${shown}`;
    })
    .join("; ");
  return text || "—";
}

export function AuditTab() {
  const [entityType, setEntityType] = useState("");
  const [actionInput, setActionInput] = useState("");
  const [action, setAction] = useState("");
  const [offset, setOffset] = useState(0);
  const logs = useResource<{ logs: AuditLog[]; meta: Meta }>(
    `/admin/audit-logs${query({ entityType, action, limit: 20, offset })}`,
  );

  const applyAction = (event: FormEvent) => {
    event.preventDefault();
    setAction(actionInput.trim());
    setOffset(0);
  };

  return (
    <div className="space-y-5">
      <TabHeader
        title="Audit log"
        description="A permanent, read-only record of every catalogue, blog and order change made by administrators."
      />
      <form onSubmit={applyAction} className="space-y-3">
        <FilterBar>
          <Field label="Record type">
            <select
              className={inputClass}
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All types</option>
              {ENTITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type === "BlogPost" ? "Blog post" : type}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Action" hint="exact, e.g. product.update">
            <input
              className={inputClass}
              maxLength={64}
              value={actionInput}
              placeholder="order.status_change"
              onChange={(e) => setActionInput(e.target.value)}
            />
          </Field>
        </FilterBar>
        <Button type="submit" variant="outline" size="sm" icon={Search}>
          Apply filters
        </Button>
      </form>
      <ResourceView
        resource={logs}
        isEmpty={(data) => data.logs.length === 0}
        empty={entityType || action ? "No records match these filters." : "No changes have been recorded yet."}
      >
        {(data) => (
          <div className="space-y-4">
            <DataTable
              caption="Audit log"
              rows={data.logs}
              columns={[
                { label: "When", cell: (l) => formatDate(l.createdAt), className: "whitespace-nowrap text-text-secondary max-sm:whitespace-normal" },
                { label: "Administrator", cell: (l) => l.actor.name },
                { label: "Action", cell: (l) => <code className="text-xs text-forest-800">{l.action}</code> },
                {
                  label: "Record",
                  cell: (l) => (
                    <div>
                      <p>{l.entityType}</p>
                      {l.entityId && <p className="text-xs text-text-subtle">#{l.entityId.slice(0, 8)}</p>}
                    </div>
                  ),
                },
                { label: "Details", cell: (l) => formatMetadata(l.metadata), className: "text-xs text-text-secondary" },
              ]}
            />
            <Pager meta={data.meta} onPage={setOffset} />
          </div>
        )}
      </ResourceView>
    </div>
  );
}
