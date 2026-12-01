import React, { useEffect, useState } from "react";
import { Check, Search, ShoppingBag, Sprout } from "lucide-react";
import { useSession } from "../auth/SessionProvider";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { SectionHeading } from "../components/ui/SectionHeading";
import { api, errorMessage, formatMoney, query } from "../lib/api";
import { EmptyState, ErrorState, LoadMore, LoadingState, inputClass, usePagedList } from "./BlogsPage";

type Category = { id: string; name: string };
type Product = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  category: Category | null;
};
type CartSummary = { cart: { itemCount: number } };
type CardFeedback = { kind: "added" | "error"; text: string };

export const MarketplacePage: React.FC = () => {
  const { session } = useSession();
  const signedIn = session.status === "authenticated";

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [cartCount, setCartCount] = useState<number | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, CardFeedback>>({});

  const list = usePagedList<Product>(`/products${query({ categoryId, q })}`, "products", 20);

  useEffect(() => {
    const controller = new AbortController();
    // Chips are a convenience: if categories fail to load, "All" still lists every product.
    api<{ categories: Category[] }>("/categories?limit=100", { signal: controller.signal })
      .then((response) => setCategories(response.categories))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search.trim().slice(0, 80)), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!signedIn) {
      setCartCount(null);
      return;
    }
    const controller = new AbortController();
    api<CartSummary>("/cart", { signal: controller.signal })
      .then((response) => setCartCount(response.cart.itemCount))
      .catch(() => undefined);
    return () => controller.abort();
  }, [signedIn]);

  async function addToCart(product: Product) {
    setAdding(product.id);
    try {
      const response = await api<CartSummary>("/cart/items", { body: { productId: product.id, quantity: 1 } });
      setCartCount(response.cart.itemCount);
      setFeedback((previous) => ({ ...previous, [product.id]: { kind: "added", text: `Added ${product.name} to your cart` } }));
    } catch (caught) {
      setFeedback((previous) => ({ ...previous, [product.id]: { kind: "error", text: errorMessage(caught) } }));
    } finally {
      setAdding(null);
    }
  }

  const filtered = Boolean(categoryId || q);
  const chips = [{ id: "", name: "All" }, ...categories];

  return (
    <main id="main-content" className="section-space">
      <div className="container-shell space-y-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            eyebrow="Marketplace"
            title="Supplies for healthier plants."
            description="Planters, substrates and care tools chosen by the Leaf & Root team."
          />
          {signedIn && (
            <Button to="/cart" variant="outline" icon={ShoppingBag} className="self-start lg:self-auto">
              Cart{cartCount !== null ? ` (${cartCount} ${cartCount === 1 ? "item" : "items"})` : ""}
            </Button>
          )}
        </div>

        <div className="space-y-4">
          <div className="relative max-w-md">
            <label htmlFor="product-search" className="sr-only">
              Search products
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-text-subtle"
              aria-hidden={true}
            />
            <input
              id="product-search"
              type="search"
              value={search}
              maxLength={80}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search products by name"
              className={`${inputClass} pl-10`}
            />
          </div>

          <nav aria-label="Marketplace categories" className="flex items-center gap-2 overflow-x-auto pb-2">
            {chips.map((category) => (
              <button
                key={category.id || "all"}
                type="button"
                aria-pressed={categoryId === category.id}
                onClick={() => setCategoryId(category.id)}
                className={`cursor-pointer whitespace-nowrap rounded-xl px-5 py-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200 ${
                  categoryId === category.id ? "bg-forest-950 text-white" : "bg-sand text-forest-900 hover:bg-forest-100"
                }`}
              >
                {category.name}
              </button>
            ))}
          </nav>
        </div>

        {list.status === "loading" && <LoadingState label="Loading products…" />}
        {list.status === "error" && <ErrorState message={list.error} onRetry={list.reload} />}
        {list.status === "ready" && list.items.length === 0 && (
          <EmptyState icon={Sprout} title={filtered ? "No products match your search" : "No products are listed yet"}>
            {filtered ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setQ("");
                  setCategoryId("");
                }}
              >
                Show all products
              </Button>
            ) : (
              <p className="text-sm text-text-secondary">Check back soon: new supplies are on their way.</p>
            )}
          </EmptyState>
        )}

        {list.status === "ready" && list.items.length > 0 && (
          <>
            <p role="status" className="text-sm text-text-secondary">
              {list.total} {list.total === 1 ? "product" : "products"}
            </p>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {list.items.map((product) => {
                const note = feedback[product.id];
                return (
                  <li key={product.id} className="surface-card flex flex-col overflow-hidden">
                    <div className="flex aspect-[4/3] items-center justify-center bg-forest-100 text-forest-400">
                      <Sprout className="size-10" strokeWidth={1.4} aria-hidden={true} />
                    </div>
                    <div className="flex flex-1 flex-col gap-3 p-5">
                      {product.category && <Badge variant="info">{product.category.name}</Badge>}
                      <h2 className="break-words text-lg font-semibold leading-snug text-forest-950">{product.name}</h2>
                      {product.description && (
                        <p className="line-clamp-3 break-words text-sm leading-6 text-text-secondary">
                          {product.description}
                        </p>
                      )}
                    </div>
                    <div className="space-y-3 border-t border-divider p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-lg font-semibold text-forest-950">
                          {formatMoney(product.priceCents, product.currency)}
                        </p>
                        {signedIn ? (
                          <Button
                            size="sm"
                            icon={ShoppingBag}
                            onClick={() => addToCart(product)}
                            disabled={adding === product.id}
                            aria-label={`Add ${product.name} to cart`}
                          >
                            {adding === product.id ? "Adding…" : "Add to cart"}
                          </Button>
                        ) : session.status === "checking" ? (
                          <Button size="sm" disabled>
                            Add to cart
                          </Button>
                        ) : (
                          <Button to="/login" size="sm" variant="outline">
                            Log in to add
                          </Button>
                        )}
                      </div>
                      <p
                        aria-live="polite"
                        className={`flex items-center gap-1.5 text-xs ${
                          note?.kind === "error" ? "text-error-strong" : "text-success-strong"
                        }`}
                      >
                        {note?.kind === "added" && <Check className="size-3.5" aria-hidden={true} />}
                        {note?.text}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <LoadMore list={list} label="Load more products" />
          </>
        )}
      </div>
    </main>
  );
};
