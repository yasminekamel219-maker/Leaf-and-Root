import React, { useState } from "react";
import { Pencil, Plus, Power, Trash2 } from "lucide-react";
import { api, formatMoney, query } from "../../lib/api";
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
  type Category,
  type FormEvent,
  type Meta,
  type Product,
} from "./shared";
import { centsToDollars, parseDollars } from "./price";

// shortcut: category pickers load the first 100 categories (API maximum per page); add search if the store outgrows that.
const CATEGORY_OPTIONS_PATH = "/categories?limit=100";

export function ProductsTab() {
  const [isActive, setIsActive] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const products = useResource<{ products: Product[]; meta: Meta }>(
    `/admin/products${query({ isActive, categoryId, limit: 20, offset })}`,
  );
  const categories = useResource<{ categories: Category[] }>(CATEGORY_OPTIONS_PATH);
  const action = useAction();

  const toggle = (product: Product) =>
    action
      .run(
        () => api(`/admin/products/${product.id}`, { method: "PATCH", body: { isActive: !product.isActive } }),
        product.isActive ? `“${product.name}” is now hidden from the shop.` : `“${product.name}” is now live in the shop.`,
      )
      .then(products.reload);

  const remove = (product: Product) => {
    if (!window.confirm(`Delete “${product.name}”? This cannot be undone.`)) return;
    void action
      .run(() => api(`/admin/products/${product.id}`, { method: "DELETE" }), `Deleted “${product.name}”.`, {
        PRODUCT_IN_USE: `“${product.name}” appears in existing orders, so it cannot be deleted. Deactivate it instead to hide it from the shop.`,
      })
      .then(products.reload);
  };

  return (
    <div className="space-y-5">
      <TabHeader
        title="Products"
        description="Every product, including inactive ones. Inactive products are hidden from browsing, carts and checkout."
        action={
          editing === null && (
            <Button type="button" icon={Plus} onClick={() => setEditing("new")}>
              New product
            </Button>
          )
        }
      />
      {editing !== null && (
        <ProductForm
          key={editing === "new" ? "new" : editing.id}
          product={editing === "new" ? null : editing}
          categories={categories.data?.categories ?? []}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            action.setNotice({ kind: "ok", text });
            products.reload();
          }}
        />
      )}
      <FilterBar>
        <Field label="Visibility">
          <select
            className={inputClass}
            value={isActive}
            onChange={(e) => {
              setIsActive(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">All products</option>
            <option value="true">Active only</option>
            <option value="false">Inactive only</option>
          </select>
        </Field>
        <Field label="Category">
          <select
            className={inputClass}
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">All categories</option>
            {categories.data?.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </Field>
      </FilterBar>
      <NoticeLine notice={action.notice} />
      <ResourceView
        resource={products}
        isEmpty={(data) => data.products.length === 0}
        empty={
          isActive || categoryId
            ? "No products match these filters."
            : "No products yet. Use “New product” to add the first one."
        }
      >
        {(data) => (
          <div className="space-y-4">
            <DataTable
              caption="Products"
              rows={data.products}
              columns={[
                {
                  label: "Product",
                  cell: (p) => (
                    <div>
                      <p className="font-semibold text-forest-950">{p.name}</p>
                      {p.description && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">{p.description}</p>
                      )}
                    </div>
                  ),
                },
                { label: "Price", cell: (p) => formatMoney(p.priceCents, p.currency) },
                { label: "Category", cell: (p) => p.category?.name ?? <span className="text-text-subtle">None</span> },
                {
                  label: "Status",
                  cell: (p) => (
                    <Badge variant={p.isActive ? "success" : "neutral"} dot>
                      {p.isActive ? "Active" : "Inactive"}
                    </Badge>
                  ),
                },
                {
                  label: "Actions",
                  cell: (p) => (
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" icon={Pencil} onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                        Edit
                      </Button>
                      <Button type="button" variant="ghost" size="sm" icon={Power} disabled={action.busy} onClick={() => void toggle(p)} aria-label={`${p.isActive ? "Deactivate" : "Activate"} ${p.name}`}>
                        {p.isActive ? "Deactivate" : "Activate"}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" icon={Trash2} disabled={action.busy} onClick={() => remove(p)} aria-label={`Delete ${p.name}`} className="text-error-strong hover:bg-error-soft">
                        Delete
                      </Button>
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

function ProductForm({
  product,
  categories,
  onClose,
  onSaved,
}: {
  product: Product | null;
  categories: Category[];
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [price, setPrice] = useState(product ? centsToDollars(product.priceCents) : "");
  const [categoryId, setCategoryId] = useState(product?.category?.id ?? "");
  const [isActive, setIsActive] = useState(product?.isActive ?? true);
  const action = useAction();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const priceCents = parseDollars(price);
    if (priceCents === null) {
      action.setNotice({ kind: "error", text: "Enter a price between 0.01 and 100000.00, with up to two decimals." });
      return;
    }
    const body = {
      name: name.trim(),
      description: description.trim() || null,
      priceCents,
      categoryId: categoryId || null,
      isActive,
    };
    const ok = await action.run(
      () =>
        product
          ? api(`/admin/products/${product.id}`, { method: "PATCH", body })
          : api("/admin/products", { body }),
      "",
      { UNKNOWN_CATEGORY: "That category no longer exists. Reload the page and pick another." },
    );
    if (ok) onSaved(product ? `Saved “${body.name}”.` : `Created “${body.name}”.`);
  };

  return (
    <form onSubmit={submit} className={panelClass} aria-label={product ? `Edit ${product.name}` : "New product"}>
      <h3 className="text-base font-semibold text-forest-950">{product ? `Edit “${product.name}”` : "New product"}</h3>
      <fieldset disabled={action.busy} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">
          <input className={inputClass} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Price in USD" hint="0.01–100000.00">
          <input
            className={inputClass}
            required
            inputMode="decimal"
            pattern="\d{1,6}(\.\d{1,2})?"
            placeholder="24.00"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
        <Field label="Category">
          <select className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">No category</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2.5 self-end pb-2.5 text-sm text-forest-950">
          <input type="checkbox" className="size-4 accent-forest-600" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          Active (visible in the shop)
        </label>
        <div className="sm:col-span-2">
          <Field label="Description" hint="optional">
            <textarea className={`${inputClass} min-h-28`} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
      </fieldset>
      <NoticeLine notice={action.notice?.kind === "error" ? action.notice : null} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={action.busy}>
          {action.busy ? "Saving…" : product ? "Save product" : "Create product"}
        </Button>
        <Button type="button" variant="outline" onClick={onClose} disabled={action.busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function CategoriesTab() {
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const categories = useResource<{ categories: Category[]; meta: Meta }>(`/categories${query({ limit: 20, offset })}`);
  const action = useAction();

  const remove = (category: Category) => {
    if (!window.confirm(`Delete the category “${category.name}”? This cannot be undone.`)) return;
    void action
      .run(() => api(`/admin/categories/${category.id}`, { method: "DELETE" }), `Deleted “${category.name}”.`, {
        CATEGORY_IN_USE: `“${category.name}” still has products. Move those products to another category first.`,
      })
      .then(categories.reload);
  };

  return (
    <div className="space-y-5">
      <TabHeader
        title="Categories"
        description="Group products for browsing. A category can be deleted only when no product uses it."
        action={
          editing === null && (
            <Button type="button" icon={Plus} onClick={() => setEditing("new")}>
              New category
            </Button>
          )
        }
      />
      {editing !== null && (
        <CategoryForm
          key={editing === "new" ? "new" : editing.id}
          category={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            action.setNotice({ kind: "ok", text });
            categories.reload();
          }}
        />
      )}
      <NoticeLine notice={action.notice} />
      <ResourceView
        resource={categories}
        isEmpty={(data) => data.categories.length === 0}
        empty="No categories yet. Use “New category” to add the first one."
      >
        {(data) => (
          <div className="space-y-4">
            <DataTable
              caption="Categories"
              rows={data.categories}
              columns={[
                { label: "Name", cell: (c) => <span className="font-semibold text-forest-950">{c.name}</span> },
                {
                  label: "Description",
                  cell: (c) => c.description ?? <span className="text-text-subtle">None</span>,
                  className: "text-text-secondary",
                },
                {
                  label: "Actions",
                  cell: (c) => (
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" icon={Pencil} onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                        Edit
                      </Button>
                      <Button type="button" variant="ghost" size="sm" icon={Trash2} disabled={action.busy} onClick={() => remove(c)} aria-label={`Delete ${c.name}`} className="text-error-strong hover:bg-error-soft">
                        Delete
                      </Button>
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

function CategoryForm({
  category,
  onClose,
  onSaved,
}: {
  category: Category | null;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const action = useAction();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = { name: name.trim(), description: description.trim() || null };
    const ok = await action.run(
      () =>
        category
          ? api(`/admin/categories/${category.id}`, { method: "PATCH", body })
          : api("/admin/categories", { body }),
      "",
      { CATEGORY_NAME_TAKEN: `A category named “${body.name}” already exists. Choose another name.` },
    );
    if (ok) onSaved(category ? `Saved “${body.name}”.` : `Created “${body.name}”.`);
  };

  return (
    <form onSubmit={submit} className={panelClass} aria-label={category ? `Edit ${category.name}` : "New category"}>
      <h3 className="text-base font-semibold text-forest-950">{category ? `Edit “${category.name}”` : "New category"}</h3>
      <fieldset disabled={action.busy} className="grid gap-4">
        <Field label="Name">
          <input className={inputClass} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Description" hint="optional">
          <textarea className={`${inputClass} min-h-24`} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </fieldset>
      <NoticeLine notice={action.notice?.kind === "error" ? action.notice : null} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={action.busy}>
          {action.busy ? "Saving…" : category ? "Save category" : "Create category"}
        </Button>
        <Button type="button" variant="outline" onClick={onClose} disabled={action.busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
