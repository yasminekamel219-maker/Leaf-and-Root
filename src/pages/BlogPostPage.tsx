import React, { useEffect, useState } from "react";
import { useParams } from "react-router";
import { ArrowLeft, BookOpen, Calendar, UserRound } from "lucide-react";
import { Button } from "../components/ui/Button";
import { ApiError, api, errorMessage } from "../lib/api";
import { EmptyState, ErrorState, LoadingState, formatDay } from "./BlogsPage";

type BlogPost = {
  id: string;
  slug: string;
  title: string;
  content: string;
  publishedAt: string | null;
  author: { id: string; name: string };
};

type State = { status: "loading" } | { status: "ready"; post: BlogPost } | { status: "missing" } | { status: "error"; message: string };

export const BlogPostPage: React.FC = () => {
  const { slug = "" } = useParams();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    api<{ post: BlogPost }>(`/blogs/${encodeURIComponent(slug)}`, { signal: controller.signal })
      .then(({ post }) => setState({ status: "ready", post }))
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setState(
          caught instanceof ApiError && (caught.status === 404 || caught.status === 422)
            ? { status: "missing" }
            : { status: "error", message: errorMessage(caught) },
        );
      });
    return () => controller.abort();
  }, [slug, attempt]);

  return (
    <main id="main-content" className="section-space">
      <div className="container-shell max-w-3xl space-y-8">
        <Button to="/blogs" variant="ghost" size="sm" icon={ArrowLeft} className="-ml-3">
          All articles
        </Button>

        {state.status === "loading" && <LoadingState label="Loading article…" />}
        {state.status === "error" && (
          <ErrorState message={state.message} onRetry={() => setAttempt((previous) => previous + 1)} />
        )}
        {state.status === "missing" && (
          <EmptyState icon={BookOpen} title="We could not find that article">
            <p className="text-sm text-text-secondary">It may have been unpublished or the link is mistyped.</p>
            <Button to="/blogs" variant="outline" size="sm">
              Browse all articles
            </Button>
          </EmptyState>
        )}

        {state.status === "ready" && (
          <article className="space-y-8">
            <header className="space-y-5">
              <p className="eyebrow">Botanical guide</p>
              <h1 className="section-title break-words">{state.post.title}</h1>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-text-secondary">
                <span className="flex items-center gap-1.5">
                  <UserRound className="size-4 text-forest-600" aria-hidden={true} />
                  {state.post.author.name}
                </span>
                <span className="flex items-center gap-1.5">
                  <Calendar className="size-4 text-forest-600" aria-hidden={true} />
                  <time dateTime={state.post.publishedAt ?? undefined}>{formatDay(state.post.publishedAt)}</time>
                </span>
              </div>
            </header>
            <div className="surface-card space-y-5 p-6 text-base leading-8 text-text-primary sm:p-10">
              {state.post.content
                .split(/\n\s*\n/)
                .filter((paragraph) => paragraph.trim())
                .map((paragraph, index) => (
                  <p key={index} className="whitespace-pre-line break-words">
                    {paragraph.trim()}
                  </p>
                ))}
            </div>
          </article>
        )}
      </div>
    </main>
  );
};
