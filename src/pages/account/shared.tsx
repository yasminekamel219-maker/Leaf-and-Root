import React, { useEffect, useState } from "react";
import { AlertCircle, RotateCw } from "lucide-react";
import { api, errorMessage } from "../../lib/api";
import { Button } from "../../components/ui/Button";

export type ListMeta = { total: number; limit: number; offset: number; unreadCount?: number };
export type Plant = {
  id: string;
  name: string;
  species: string | null;
  location: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
};
export type CareTaskType = "WATERING" | "FERTILIZING" | "PRUNING" | "REPOTTING" | "PEST_CHECK" | "OTHER";
export type CareTask = {
  id: string;
  plantId: string;
  type: CareTaskType;
  title: string;
  notes: string | null;
  dueAt: string | null;
  completedAt: string | null;
  completionNote: string | null;
  createdAt: string;
  plant?: { id: string; name: string };
};
export type OrderItem = {
  productId: string;
  productName: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
};
export type Order = {
  id: string;
  status: string;
  currency: string;
  totalCents: number;
  lineCount: number;
  createdAt: string;
  items?: OrderItem[];
};
export type AppNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  orderId: string | null;
  postId: string | null;
  readAt: string | null;
  createdAt: string;
};

export const PAGE_SIZE = 20;

export const inputClass =
  "w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm text-text-primary focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100 disabled:opacity-60";
export const labelClass = "font-semibold block mb-1 text-xs text-forest-950";

/** Empty optional text → null, because the API rejects "" for optional fields. */
export const optional = (value: string) => value.trim() || null;

type ApiState<T> = { data?: T; error?: string; loading: boolean };

/** GETs `path` (skipped when null). Keeps the last data on screen while reloading. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<ApiState<T>>({ loading: path !== null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    setState((previous) => ({ data: previous.data, loading: true }));
    api<T>(path, { signal: controller.signal }).then(
      (data) => setState({ data, loading: false }),
      (error) => {
        if (!controller.signal.aborted) setState((previous) => ({ data: previous.data, error: errorMessage(error), loading: false }));
      },
    );
    return () => controller.abort();
  }, [path, attempt]);

  return { ...state, reload: () => setAttempt((value) => value + 1) };
}

export function LoadingState({ label }: { label: string }) {
  return (
    <p role="status" className="py-8 text-center text-sm text-text-secondary">
      {label}
    </p>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-xl border border-error-border bg-error-soft p-4 text-sm text-error-strong sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden={true} />
        <span>{message}</span>
      </p>
      <Button type="button" variant="outline" size="sm" icon={RotateCw} onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-forest-50 px-5 py-8 text-center">
      <p className="text-sm font-semibold text-forest-950">{title}</p>
      {children && <div className="mt-2 text-sm text-text-secondary">{children}</div>}
    </div>
  );
}

/** Loading / error / ready switch for a useApi result. */
export function Async<T>({
  result,
  loadingLabel,
  children,
}: {
  result: ApiState<T> & { reload: () => void };
  loadingLabel: string;
  children: (data: T) => React.ReactNode;
}) {
  if (result.data === undefined) {
    if (result.error) return <ErrorState message={result.error} onRetry={result.reload} />;
    return <LoadingState label={loadingLabel} />;
  }
  return (
    <div className="space-y-4" aria-busy={result.loading}>
      {result.error && <ErrorState message={result.error} onRetry={result.reload} />}
      {children(result.data)}
    </div>
  );
}

/** Polite success / assertive error line for forms and actions. */
export function FormMessage({ success, error }: { success?: string; error?: string }) {
  return (
    <>
      <p role="status" aria-live="polite" className={success ? "rounded-lg border border-success-border bg-success-soft p-3 text-xs text-success-strong" : "sr-only"}>
        {success ?? ""}
      </p>
      {error && (
        <p role="alert" className="rounded-lg border border-error-border bg-error-soft p-3 text-xs text-error-strong">
          {error}
        </p>
      )}
    </>
  );
}

export function Pager({ meta, onChange }: { meta: ListMeta; onChange: (offset: number) => void }) {
  if (meta.total <= meta.limit && meta.offset === 0) return null;
  const from = meta.total === 0 ? 0 : meta.offset + 1;
  const to = Math.min(meta.offset + meta.limit, meta.total);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 pt-2">
      <p className="text-xs text-text-subtle">
        Showing {from}–{to} of {meta.total}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={meta.offset === 0} onClick={() => onChange(Math.max(0, meta.offset - meta.limit))}>
          Previous
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={to >= meta.total} onClick={() => onChange(meta.offset + meta.limit)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

/** Segmented filter (aria-pressed buttons). */
export function FilterGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-white p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200 ${
            value === option.value ? "bg-forest-600 text-white" : "text-text-secondary hover:bg-forest-50 hover:text-forest-950"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function PanelHeading({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold text-forest-950">{title}</h2>
        {description && <p className="mt-1 text-sm text-text-secondary">{description}</p>}
      </div>
      {action}
    </div>
  );
}
