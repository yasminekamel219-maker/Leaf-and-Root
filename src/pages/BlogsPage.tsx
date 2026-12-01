import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { AlertCircle, BookOpen, Calendar, Loader2, type LucideIcon } from "lucide-react";
import { Button } from "../components/ui/Button";
import { SectionHeading } from "../components/ui/SectionHeading";
import { api, errorMessage } from "../lib/api";

/* ---------- Shared building blocks for the public data pages (Marketplace, Cart, Community, Blogs) ---------- */

export const inputClass =
  "w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100";

export const LoadingState: React.FC<{ label: string }> = ({ label }) => (
  <p role="status" className="flex items-center gap-2 py-10 text-sm text-text-secondary">
    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden={true} />
    {label}
  </p>
);

export const ErrorState: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="surface-card flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center">
    <AlertCircle className="size-5 shrink-0 text-error" aria-hidden={true} />
    <p className="flex-1 text-sm text-error-strong">{message}</p>
    <Button variant="outline" size="sm" onClick={onRetry}>
      Try again
    </Button>
  </div>
);

export const EmptyState: React.FC<{ icon: LucideIcon; title: string; children?: React.ReactNode }> = ({
  icon: Icon,
  title,
  children,
}) => (
  <div className="surface-card flex flex-col items-center gap-3 px-6 py-14 text-center">
    <span className="flex size-12 items-center justify-center rounded-full bg-forest-100 text-forest-700">
      <Icon className="size-5" aria-hidden={true} />
    </span>
    <p className="text-lg font-semibold text-forest-950">{title}</p>
    {children}
  </div>
);

/** Card shown to guests on pages that need an account. */
export const SignInPrompt: React.FC<{ icon: LucideIcon; title: string; text: string }> = ({
  icon: Icon,
  title,
  text,
}) => (
  <div className="surface-card mx-auto flex max-w-xl flex-col items-center gap-4 p-8 text-center sm:p-10">
    <span className="flex size-12 items-center justify-center rounded-full bg-forest-100 text-forest-700">
      <Icon className="size-5" aria-hidden={true} />
    </span>
    <h2 className="text-2xl font-semibold text-forest-950">{title}</h2>
    <p className="text-sm leading-7 text-text-secondary">{text}</p>
    <div className="flex flex-wrap justify-center gap-3">
      <Button to="/login">Log in</Button>
      <Button to="/signup" variant="outline">
        Create an account
      </Button>
    </div>
  </div>
);

type ListResponse = Record<string, unknown> & { meta: { total: number } };

/**
 * Offset-paginated list from the API. `path` may already carry a query string; `key` is the array's name
 * in `data` (e.g. "products"). Items added locally are de-duplicated when later pages arrive.
 */
export function usePagedList<T extends { id: string }>(path: string, key: string, limit: number, enabled = true) {
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pathRef = useRef(path);
  pathRef.current = path;

  const url = useCallback(
    (from: number) => `${path}${path.includes("?") ? "&" : "?"}limit=${limit}&offset=${from}`,
    [path, limit],
  );

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setStatus("loading");
    setMoreError("");
    api<ListResponse>(url(0), { signal: controller.signal })
      .then((response) => {
        const page = response[key] as T[];
        setItems(page);
        setOffset(page.length);
        setTotal(response.meta.total);
        setStatus("ready");
      })
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(caught));
        setStatus("error");
      });
    return () => controller.abort();
  }, [url, key, enabled, attempt]);

  async function loadMore() {
    const requested = path;
    setLoadingMore(true);
    setMoreError("");
    try {
      const response = await api<ListResponse>(url(offset));
      if (pathRef.current !== requested) return; // filters changed while loading
      const page = response[key] as T[];
      setItems((previous) => [...previous, ...page.filter((item) => !previous.some((p) => p.id === item.id))]);
      setOffset((previous) => previous + page.length);
      setTotal(response.meta.total);
    } catch (caught) {
      setMoreError(errorMessage(caught));
    } finally {
      setLoadingMore(false);
    }
  }

  return {
    items,
    setItems,
    total,
    status,
    error,
    moreError,
    loadingMore,
    hasMore: offset < total,
    loadMore,
    reload: () => setAttempt((previous) => previous + 1),
    /** For newest-first lists: a new item shifts every server page by one. */
    prepend: (item: T) => {
      setItems((previous) => [item, ...previous]);
      setOffset((previous) => previous + 1);
      setTotal((previous) => previous + 1);
    },
    /** For oldest-first lists: the new item arrives again on the last page and is de-duplicated. */
    append: (item: T) => {
      setItems((previous) => [...previous, item]);
      setTotal((previous) => previous + 1);
    },
  };
}

export const LoadMore: React.FC<{
  list: { hasMore: boolean; loadingMore: boolean; moreError: string; loadMore: () => void };
  label?: string;
}> = ({ list, label = "Load more" }) =>
  list.hasMore || list.moreError ? (
    <div className="flex flex-col items-center gap-2">
      {list.moreError && (
        <p role="alert" className="text-sm text-error-strong">
          {list.moreError}
        </p>
      )}
      {list.hasMore && (
        <Button variant="outline" onClick={list.loadMore} disabled={list.loadingMore}>
          {list.loadingMore ? "Loading…" : label}
        </Button>
      )}
    </div>
  ) : null;

export const formatDay = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "long" }).format(new Date(iso)) : "Unpublished";

/* ---------- Blogs list ---------- */

type BlogSummary = {
  id: string;
  slug: string;
  title: string;
  publishedAt: string | null;
  author: { id: string; name: string };
};

export const BlogsPage: React.FC = () => {
  const list = usePagedList<BlogSummary>("/blogs", "posts", 12);

  return (
    <main id="main-content" className="section-space">
      <div className="container-shell space-y-12">
        <SectionHeading
          eyebrow="Botanical guides"
          title="Useful plant knowledge, thoughtfully explained."
          description="Care guides written by the Leaf & Root team, newest first."
        />

        {list.status === "loading" && <LoadingState label="Loading articles…" />}
        {list.status === "error" && <ErrorState message={list.error} onRetry={list.reload} />}
        {list.status === "ready" && list.items.length === 0 && (
          <EmptyState icon={BookOpen} title="No articles published yet">
            <p className="text-sm text-text-secondary">New guides will appear here as soon as they are published.</p>
          </EmptyState>
        )}

        {list.status === "ready" && list.items.length > 0 && (
          <>
            <ul className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
              {list.items.map((post) => (
                <li key={post.id}>
                  <Link
                    to={`/blogs/${post.slug}`}
                    className="surface-card group flex h-full flex-col overflow-hidden transition hover:border-forest-400 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200"
                  >
                    <div className="flex aspect-[16/7] items-center justify-center bg-forest-100 text-forest-400">
                      <BookOpen className="size-8" strokeWidth={1.5} aria-hidden={true} />
                    </div>
                    <div className="flex-1 space-y-3 p-6">
                      <p className="flex items-center gap-1.5 text-xs text-text-subtle">
                        <Calendar className="size-3.5" aria-hidden={true} />
                        <time dateTime={post.publishedAt ?? undefined}>{formatDay(post.publishedAt)}</time>
                      </p>
                      <h2 className="break-words text-xl font-semibold leading-snug text-forest-950">{post.title}</h2>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-divider p-6 pt-4 text-xs">
                      <span className="min-w-0 truncate font-medium text-text-subtle">By {post.author.name}</span>
                      <span className="shrink-0 font-semibold text-forest-700 group-hover:text-forest-950">
                        Read article
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <LoadMore list={list} label="Load more articles" />
          </>
        )}
      </div>
    </main>
  );
};
