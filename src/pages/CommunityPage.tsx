import React, { useId, useState } from "react";
import { Heart, MessageCircle, Pencil, Users } from "lucide-react";
import { useSession } from "../auth/SessionProvider";
import { Button } from "../components/ui/Button";
import { SectionHeading } from "../components/ui/SectionHeading";
import { api, errorMessage, formatDate } from "../lib/api";
import { EmptyState, ErrorState, LoadMore, LoadingState, SignInPrompt, inputClass, usePagedList } from "./BlogsPage";

type Author = { id: string; name: string };
type Post = {
  id: string;
  content: string;
  author: Author;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  createdAt: string;
  updatedAt: string;
};
type Comment = { id: string; postId: string; content: string; author: Author; createdAt: string };

const POST_MAX = 5000;
const COMMENT_MAX = 2000;

export const CommunityPage: React.FC = () => {
  const { session, retry } = useSession();

  return (
    <main id="main-content" className="section-space">
      <div className="container-shell max-w-3xl space-y-10">
        <SectionHeading
          eyebrow="Community"
          title="Grow alongside other plant lovers."
          description="Share what is thriving, ask about what is struggling, and learn from people caring for the same plants."
        />
        {session.status === "checking" && <LoadingState label="Checking your session…" />}
        {session.status === "unavailable" && (
          <ErrorState message="We could not confirm whether you are signed in." onRetry={retry} />
        )}
        {session.status === "guest" && (
          <SignInPrompt
            icon={Users}
            title="Join the conversation"
            text="The community is open to members. Log in or create a free account to read posts, share your own and reply to others."
          />
        )}
        {session.status === "authenticated" && <Feed userId={session.user.id} />}
      </div>
    </main>
  );
};

/** Textarea with a visible label, character counter and submit button; clears itself once `onSubmit` succeeds. */
const Composer: React.FC<{
  label: string;
  max: number;
  submitLabel: string;
  initial?: string;
  rows?: number;
  onSubmit: (content: string) => Promise<void>;
  onCancel?: () => void;
}> = ({ label, max, submitLabel, initial = "", rows = 4, onSubmit, onCancel }) => {
  const id = useId();
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const trimmed = text.trim();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!trimmed) return;
    setSending(true);
    setError("");
    try {
      await onSubmit(trimmed);
      setText("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold text-forest-950">
        {label}
      </label>
      <textarea
        id={id}
        value={text}
        rows={rows}
        maxLength={max}
        onChange={(event) => setText(event.target.value)}
        aria-describedby={`${id}-count`}
        className={`${inputClass} resize-y`}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span id={`${id}-count`} className="text-xs text-text-subtle">
          {text.length.toLocaleString()} / {max.toLocaleString()} characters
        </span>
        <div className="flex gap-2">
          {onCancel && (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" disabled={sending || !trimmed}>
            {sending ? "Saving…" : submitLabel}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-error-strong">
          {error}
        </p>
      )}
    </form>
  );
};

const Feed: React.FC<{ userId: string }> = ({ userId }) => {
  const list = usePagedList<Post>("/community/posts", "posts", 20);

  return (
    <div className="space-y-8">
      <div className="surface-card p-6">
        <Composer
          label="Share something with the community"
          max={POST_MAX}
          submitLabel="Post"
          onSubmit={async (content) => {
            const { post } = await api<{ post: Post }>("/community/posts", { body: { content } });
            list.prepend(post);
          }}
        />
      </div>

      {list.status === "loading" && <LoadingState label="Loading posts…" />}
      {list.status === "error" && <ErrorState message={list.error} onRetry={list.reload} />}
      {list.status === "ready" && list.items.length === 0 && (
        <EmptyState icon={Users} title="No posts yet">
          <p className="text-sm text-text-secondary">Start the conversation with the first post.</p>
        </EmptyState>
      )}
      {list.status === "ready" && list.items.length > 0 && (
        <>
          <ul className="space-y-6">
            {list.items.map((post) => (
              <li key={post.id}>
                <PostCard initial={post} isAuthor={post.author.id === userId} />
              </li>
            ))}
          </ul>
          <LoadMore list={list} label="Load more posts" />
        </>
      )}
    </div>
  );
};

const PostCard: React.FC<{ initial: Post; isAuthor: boolean }> = ({ initial, isAuthor }) => {
  const [post, setPost] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [likeError, setLikeError] = useState("");
  const commentsId = useId();
  const edited = post.updatedAt !== post.createdAt;

  async function toggleLike() {
    const before = post;
    const liked = !before.likedByMe;
    setLikeError("");
    setPost({ ...before, likedByMe: liked, likeCount: before.likeCount + (liked ? 1 : -1) });
    try {
      await api(`/community/posts/${post.id}/like`, { method: liked ? "PUT" : "DELETE" });
    } catch (caught) {
      setPost((current) => ({ ...current, likedByMe: before.likedByMe, likeCount: before.likeCount }));
      setLikeError(errorMessage(caught));
    }
  }

  return (
    <article className="surface-card space-y-4 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-semibold text-forest-950">{post.author.name}</p>
        <p className="text-xs text-text-subtle">
          <time dateTime={post.createdAt}>{formatDate(post.createdAt)}</time>
          {edited && " (edited)"}
        </p>
      </header>

      {editing ? (
        <Composer
          label="Edit your post"
          max={POST_MAX}
          submitLabel="Save changes"
          initial={post.content}
          onCancel={() => setEditing(false)}
          onSubmit={async (content) => {
            const response = await api<{ post: Post }>(`/community/posts/${post.id}`, {
              method: "PATCH",
              body: { content },
            });
            setPost(response.post);
            setEditing(false);
          }}
        />
      ) : (
        <p className="whitespace-pre-line break-words text-sm leading-7 text-text-primary">{post.content}</p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-divider pt-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={toggleLike}
          aria-pressed={post.likedByMe}
          aria-label={`${post.likedByMe ? "Unlike" : "Like"} post by ${post.author.name}, ${post.likeCount} ${post.likeCount === 1 ? "like" : "likes"}`}
        >
          <Heart
            className={`size-4 ${post.likedByMe ? "fill-error text-error" : ""}`}
            strokeWidth={1.8}
            aria-hidden={true}
          />
          {post.likeCount}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon={MessageCircle}
          aria-expanded={showComments}
          aria-controls={commentsId}
          onClick={() => setShowComments((open) => !open)}
        >
          {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
        </Button>
        {isAuthor && !editing && (
          <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setEditing(true)} className="ml-auto">
            Edit
          </Button>
        )}
      </div>
      {likeError && (
        <p role="alert" className="text-sm text-error-strong">
          {likeError}
        </p>
      )}

      <div id={commentsId} hidden={!showComments}>
        {showComments && (
          <Comments
            postId={post.id}
            onAdded={() => setPost((current) => ({ ...current, commentCount: current.commentCount + 1 }))}
          />
        )}
      </div>
    </article>
  );
};

const Comments: React.FC<{ postId: string; onAdded: () => void }> = ({ postId, onAdded }) => {
  const list = usePagedList<Comment>(`/community/posts/${postId}/comments`, "comments", 20);

  return (
    <div className="space-y-4 rounded-xl bg-forest-50 p-4 sm:p-5">
      {list.status === "loading" && <LoadingState label="Loading comments…" />}
      {list.status === "error" && <ErrorState message={list.error} onRetry={list.reload} />}
      {list.status === "ready" && (
        <>
          {list.items.length === 0 ? (
            <p className="text-sm text-text-secondary">No comments yet.</p>
          ) : (
            <ul className="space-y-4">
              {list.items.map((comment) => (
                <li key={comment.id} className="space-y-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
                    <span className="font-semibold text-forest-950">{comment.author.name}</span>
                    <time dateTime={comment.createdAt} className="text-text-subtle">
                      {formatDate(comment.createdAt)}
                    </time>
                  </p>
                  <p className="whitespace-pre-line break-words text-sm leading-6 text-text-primary">{comment.content}</p>
                </li>
              ))}
            </ul>
          )}
          <LoadMore list={list} label="Load more comments" />
        </>
      )}
      <Composer
        label="Add a comment"
        max={COMMENT_MAX}
        rows={2}
        submitLabel="Comment"
        onSubmit={async (content) => {
          const { comment } = await api<{ comment: Comment }>(`/community/posts/${postId}/comments`, {
            body: { content },
          });
          list.append(comment);
          onAdded();
        }}
      />
    </div>
  );
};
