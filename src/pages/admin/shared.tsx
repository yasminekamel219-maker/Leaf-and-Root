import React, { useEffect, useState, type ReactNode } from "react";
import { AlertCircle, RotateCw } from "lucide-react";
import { api, ApiError, errorMessage } from "../../lib/api";
import { Button } from "../../components/ui/Button";

export type Meta = { total: number; limit: number; offset: number };
export type Category = {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
};
export type Product = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  category: { id: string; name: string } | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};
export type BlogStatus = "DRAFT" | "PUBLISHED";
export type BlogPost = {
  id: string;
  slug: string;
  title: string;
  content?: string;
  status: BlogStatus;
  publishedAt: string | null;
  author: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
};
export const ORDER_STATUSES = ["PLACED", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type Order = {
  id: string;
  status: OrderStatus;
  currency: string;
  totalCents: number;
  lineCount: number;
  createdAt: string;
  updatedAt: string;
  user: { id: string; name: string; email: string };
  items?: {
    productId: string;
    productName: string;
    unitPriceCents: number;
    quantity: number;
    lineTotalCents: number;
  }[];
};

export const inputClass =
  "w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm text-text-primary focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100 disabled:opacity-60";

/** GETs `path` and re-runs when the path changes or `reload()` is called. Keeps the last data while reloading. */
export function useResource<T>(path: string) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState((previous) => ({ data: previous.data, loading: true }));
    api<T>(path, { signal: controller.signal }).then(
      (data) => !controller.signal.aborted && setState({ data, loading: false }),
      (error) => !controller.signal.aborted && setState({ loading: false, error: errorMessage(error) }),
    );
    return () => controller.abort();
  }, [path, attempt]);
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}

export type Notice = { kind: "ok" | "error"; text: string } | null;

/** Runs a write, tracks `busy`, and turns the outcome into a notice. `codes` maps API error codes to friendlier text. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  async function run(fn: () => Promise<unknown>, success: string, codes: Record<string, string> = {}) {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
      setNotice({ kind: "ok", text: success });
      return true;
    } catch (error) {
      setNotice({ kind: "error", text: describeError(error, codes) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, notice, setNotice, run };
}

export function describeError(error: unknown, codes: Record<string, string> = {}): string {
  if (error instanceof ApiError) {
    if (codes[error.code]) return codes[error.code];
    if (error.code === "VALIDATION_ERROR" && Array.isArray(error.details)) {
      const issues = error.details
        .map((issue: { path?: unknown[]; message?: string }) =>
          [issue.path?.join("."), issue.message].filter(Boolean).join(": "),
        )
        .filter(Boolean);
      if (issues.length) return `${error.message} ${issues.join("; ")}`;
    }
  }
  return errorMessage(error);
}

/** Always-mounted polite live region so results are announced. */
export function NoticeLine({ notice }: { notice: Notice }) {
  return (
    <div aria-live="polite" role="status">
      {notice && (
        <p
          className={`rounded-lg border p-3 text-sm ${
            notice.kind === "ok"
              ? "border-success-border bg-success-soft text-success-strong"
              : "border-error-border bg-error-soft text-error-strong"
          }`}
        >
          {notice.text}
        </p>
      )}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold text-forest-950">
        {label}
        {hint && <span className="ml-1 font-normal text-text-subtle">({hint})</span>}
      </span>
      {children}
    </label>
  );
}

/** Loading, error-with-retry and empty states around a resource; renders children only with data. */
export function ResourceView<T>({
  resource,
  isEmpty,
  empty,
  children,
}: {
  resource: { data?: T; error?: string; loading: boolean; reload: () => void };
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (resource.error) {
    return (
      <div className="surface-card flex flex-col items-start gap-3 p-6" role="alert">
        <p className="flex items-center gap-2 text-sm text-error-strong">
          <AlertCircle className="size-4 shrink-0" aria-hidden={true} />
          {resource.error}
        </p>
        <Button type="button" variant="outline" size="sm" icon={RotateCw} onClick={resource.reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (resource.data === undefined) {
    return (
      <p role="status" className="surface-card p-6 text-sm text-text-secondary">
        Loading…
      </p>
    );
  }
  if (isEmpty?.(resource.data)) {
    return <div className="surface-card p-6 text-sm text-text-secondary">{empty}</div>;
  }
  return <div aria-busy={resource.loading}>{children(resource.data)}</div>;
}

export type Column<T> = { label: string; cell: (row: T) => ReactNode; className?: string };

/** A table on wide screens; each row becomes a labelled card under 640px. */
export function DataTable<T extends { id: string }>({
  caption,
  rows,
  columns,
  rowClassName,
}: {
  caption: string;
  rows: T[];
  columns: Column<T>[];
  rowClassName?: (row: T) => string;
}) {
  return (
    <div className="surface-card overflow-hidden">
      <table className="w-full text-left text-sm max-sm:block">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-forest-50 text-xs text-text-secondary max-sm:hidden">
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col" className="px-4 py-3 font-semibold">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-divider max-sm:block">
          {rows.map((row) => (
            <tr key={row.id} className={`align-top max-sm:block max-sm:space-y-2 max-sm:p-4 ${rowClassName?.(row) ?? ""}`}>
              {columns.map((column) => (
                <td
                  key={column.label}
                  className={`px-4 py-3 [overflow-wrap:anywhere] max-sm:block max-sm:p-0 ${column.className ?? ""}`}
                >
                  <span className="block text-xs font-semibold text-text-subtle sm:hidden">{column.label}</span>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ meta, onPage }: { meta?: Meta; onPage: (offset: number) => void }) {
  if (!meta || meta.total <= meta.limit) return null;
  const end = Math.min(meta.offset + meta.limit, meta.total);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm text-text-secondary">
      <p>
        Showing {Math.min(meta.offset + 1, meta.total)}–{end} of {meta.total}
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={meta.offset === 0}
          onClick={() => onPage(Math.max(0, meta.offset - meta.limit))}
        >
          Previous
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={end >= meta.total} onClick={() => onPage(end)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

export function TabHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 className="text-xl font-semibold text-forest-950">{title}</h2>
        <p className="mt-1 text-sm text-text-secondary">{description}</p>
      </div>
      {action}
    </div>
  );
}

export const panelClass = "surface-card space-y-4 p-5 sm:p-6";

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(12rem,16rem))]">{children}</div>;
}

export type FormEvent = React.FormEvent<HTMLFormElement>;
