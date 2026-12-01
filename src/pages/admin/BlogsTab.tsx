import React, { useState } from "react";
import { Link } from "react-router";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { api, formatDate, query } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import {
  DataTable,
  Field,
  FilterBar,
  NoticeLine,
  Pager,
  ResourceView,
  TabHeader,
  inputClass,
  panelClass,
  useAction,
  useResource,
  type BlogPost,
  type BlogStatus,
  type FormEvent,
  type Meta,
} from "./shared";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function toSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 160)
    .replace(/-+$/, "");
}

const SLUG_TAKEN = { SLUG_TAKEN: "Another post already uses this slug. Change the slug and save again." };

export function BlogsTab() {
  const [status, setStatus] = useState<"" | BlogStatus>("");
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const posts = useResource<{ posts: BlogPost[]; meta: Meta }>(`/admin/blogs${query({ status, limit: 20, offset })}`);
  const action = useAction();

  const setPublished = (post: BlogPost, publish: boolean) =>
    action
      .run(
        () => api(`/admin/blogs/${post.id}`, { method: "PATCH", body: { status: publish ? "PUBLISHED" : "DRAFT" } }),
        publish ? `Published “${post.title}”.` : `Moved “${post.title}” back to drafts.`,
      )
      .then(posts.reload);

  return (
    <div className="space-y-5">
      <TabHeader
        title="Blog posts"
        description="Drafts are visible only here. Published posts appear on the public blog."
        action={
          editing === null && (
            <Button type="button" icon={Plus} onClick={() => setEditing("new")}>
              New post
            </Button>
          )
        }
      />
      {editing === "new" && (
        <BlogForm
          post={null}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            action.setNotice({ kind: "ok", text });
            posts.reload();
          }}
        />
      )}
      {editing !== null && editing !== "new" && (
        <EditBlog
          key={editing}
          id={editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            action.setNotice({ kind: "ok", text });
            posts.reload();
          }}
        />
      )}
      <FilterBar>
        <Field label="Status">
          <select
            className={inputClass}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as "" | BlogStatus);
              setOffset(0);
            }}
          >
            <option value="">All posts</option>
            <option value="PUBLISHED">Published</option>
            <option value="DRAFT">Drafts</option>
          </select>
        </Field>
      </FilterBar>
      <NoticeLine notice={action.notice} />
      <ResourceView
        resource={posts}
        isEmpty={(data) => data.posts.length === 0}
        empty={status ? "No posts with this status." : "No posts yet. Use “New post” to write the first one."}
      >
        {(data) => (
          <div className="space-y-4">
            <DataTable
              caption="Blog posts"
              rows={data.posts}
              columns={[
                {
                  label: "Post",
                  cell: (p) => (
                    <div>
                      <p className="font-semibold text-forest-950">{p.title}</p>
                      <p className="text-xs text-text-subtle">/{p.slug}</p>
                    </div>
                  ),
                },
                { label: "Author", cell: (p) => p.author.name },
                {
                  label: "Status",
                  cell: (p) => (
                    <div className="space-y-1">
                      <Badge variant={p.status === "PUBLISHED" ? "success" : "warning"} dot>
                        {p.status === "PUBLISHED" ? "Published" : "Draft"}
                      </Badge>
                      {p.publishedAt && <p className="text-xs text-text-subtle">{formatDate(p.publishedAt)}</p>}
                    </div>
                  ),
                },
                { label: "Updated", cell: (p) => formatDate(p.updatedAt), className: "text-text-secondary" },
                {
                  label: "Actions",
                  cell: (p) => (
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" icon={Pencil} onClick={() => setEditing(p.id)} aria-label={`Edit ${p.title}`}>
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={action.busy}
                        onClick={() => void setPublished(p, p.status !== "PUBLISHED")}
                        aria-label={`${p.status === "PUBLISHED" ? "Unpublish" : "Publish"} ${p.title}`}
                      >
                        {p.status === "PUBLISHED" ? "Unpublish" : "Publish"}
                      </Button>
                      {p.status === "PUBLISHED" && (
                        <Link
                          to={`/blogs/${p.slug}`}
                          className="inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-sm font-semibold text-forest-700 hover:bg-forest-100 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200"
                          aria-label={`View ${p.title} on the blog`}
                        >
                          <ExternalLink className="size-4" strokeWidth={1.8} aria-hidden={true} />
                          View
                        </Link>
                      )}
                    </div>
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

/** The list omits `content`, so editing loads the full post first. */
function EditBlog({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: (text: string) => void }) {
  const post = useResource<{ post: BlogPost }>(`/admin/blogs/${id}`);
  return (
    <div className="space-y-3">
      <ResourceView resource={post}>{(data) => <BlogForm post={data.post} onClose={onClose} onSaved={onSaved} />}</ResourceView>
      {!post.data && (
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
      )}
    </div>
  );
}

function BlogForm({
  post,
  onClose,
  onSaved,
}: {
  post: BlogPost | null;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const [title, setTitle] = useState(post?.title ?? "");
  const [slug, setSlug] = useState(post?.slug ?? "");
  // New posts follow the title until the admin edits the slug by hand; existing slugs never change on their own.
  const [slugTouched, setSlugTouched] = useState(post !== null);
  const [content, setContent] = useState(post?.content ?? "");
  const [status, setStatus] = useState<BlogStatus>(post?.status ?? "DRAFT");
  const action = useAction();
  const slugValid = SLUG_PATTERN.test(slug);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!slugValid) {
      action.setNotice({ kind: "error", text: "Use only lower-case letters, digits and single hyphens in the slug." });
      return;
    }
    const body = { title: title.trim(), slug, content, status };
    const ok = await action.run(
      () => (post ? api(`/admin/blogs/${post.id}`, { method: "PATCH", body }) : api("/admin/blogs", { body })),
      "",
      SLUG_TAKEN,
    );
    if (ok) onSaved(post ? `Saved “${body.title}”.` : `Created “${body.title}”.`);
  };

  return (
    <form onSubmit={submit} className={panelClass} aria-label={post ? `Edit ${post.title}` : "New post"}>
      <h3 className="text-base font-semibold text-forest-950">{post ? `Edit “${post.title}”` : "New post"}</h3>
      <fieldset disabled={action.busy} className="grid gap-4 sm:grid-cols-2">
        <Field label="Title">
          <input
            className={inputClass}
            required
            maxLength={160}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!slugTouched) setSlug(toSlug(e.target.value));
            }}
          />
        </Field>
        <Field label="Slug" hint="lower-case, hyphens">
          <input
            className={inputClass}
            required
            maxLength={160}
            aria-invalid={slug !== "" && !slugValid}
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value.toLowerCase());
            }}
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Content" hint="plain text; blank lines separate paragraphs">
            <textarea
              className={`${inputClass} min-h-64 whitespace-pre-wrap`}
              required
              maxLength={50000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Status">
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as BlogStatus)}>
            <option value="DRAFT">Draft (hidden)</option>
            <option value="PUBLISHED">Published (public)</option>
          </select>
        </Field>
      </fieldset>
      {slug !== "" && !slugValid && (
        <p className="text-xs text-error-strong">Use only lower-case letters, digits and single hyphens, e.g. “repotting-a-monstera”.</p>
      )}
      <NoticeLine notice={action.notice?.kind === "error" ? action.notice : null} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={action.busy}>
          {action.busy ? "Saving…" : post ? "Save post" : "Create post"}
        </Button>
        <Button type="button" variant="outline" onClick={onClose} disabled={action.busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
