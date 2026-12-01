import React, { useEffect, useState } from "react";
import { CheckCircle2, Minus, Plus, ShoppingBag, Sprout, Trash2 } from "lucide-react";
import { useSession } from "../auth/SessionProvider";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { SectionHeading } from "../components/ui/SectionHeading";
import { ApiError, api, errorMessage, formatMoney } from "../lib/api";
import { EmptyState, ErrorState, LoadingState, SignInPrompt } from "./BlogsPage";

type CartLine = {
  product: { id: string; name: string; priceCents: number };
  quantity: number;
  available: boolean;
  lineTotalCents: number;
};
type Cart = {
  items: CartLine[];
  currency: string;
  itemCount: number;
  subtotalCents: number;
  hasUnavailableItems: boolean;
};
type Order = { id: string; currency: string; totalCents: number; lineCount: number };

export const CartPage: React.FC = () => {
  const { session, retry } = useSession();

  return (
    <main id="main-content" className="section-space">
      <div className="container-shell space-y-10">
        <SectionHeading eyebrow="Marketplace" title="Your cart" />
        {session.status === "checking" && <LoadingState label="Checking your session…" />}
        {session.status === "unavailable" && (
          <ErrorState message="We could not confirm whether you are signed in." onRetry={retry} />
        )}
        {session.status === "guest" && (
          <SignInPrompt
            icon={ShoppingBag}
            title="Log in to see your cart"
            text="Your cart is saved to your account, so you can pick up where you left off on any device."
          />
        )}
        {session.status === "authenticated" && <CartView />}
      </div>
    </main>
  );
};

const CartView: React.FC = () => {
  const [cart, setCart] = useState<Cart | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [order, setOrder] = useState<Order | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    api<{ cart: Cart }>("/cart", { signal: controller.signal })
      .then((response) => setCart(response.cart))
      .catch((caught) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(caught));
      });
    return () => controller.abort();
  }, [attempt]);

  async function change(productId: string, request: () => Promise<{ cart: Cart }>) {
    setBusy(productId);
    setActionError("");
    try {
      setCart((await request()).cart);
    } catch (caught) {
      setActionError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  const setQuantity = (productId: string, quantity: number) =>
    change(productId, () =>
      api<{ cart: Cart }>(`/cart/items/${encodeURIComponent(productId)}`, { method: "PATCH", body: { quantity } }),
    );
  const remove = (productId: string) =>
    change(productId, () => api<{ cart: Cart }>(`/cart/items/${encodeURIComponent(productId)}`, { method: "DELETE" }));

  async function placeOrder() {
    if (!cart) return;
    setBusy("order");
    setActionError("");
    try {
      const response = await api<{ order: Order }>("/orders", { method: "POST" });
      setOrder(response.order);
      setCart({ ...cart, items: [], itemCount: 0, subtotalCents: 0, hasUnavailableItems: false });
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "PRODUCT_UNAVAILABLE") {
        const ids = (caught.details as { productIds?: string[] } | undefined)?.productIds ?? [];
        const names = cart.items.filter((line) => ids.includes(line.product.id)).map((line) => line.product.name);
        setActionError(
          `Some items are no longer available${names.length ? `: ${names.join(", ")}` : ""}. Remove them to place your order.`,
        );
        setAttempt((previous) => previous + 1);
      } else if (caught instanceof ApiError && caught.code === "CART_EMPTY") {
        setActionError("Your cart is empty, so there is nothing to order.");
        setAttempt((previous) => previous + 1);
      } else {
        setActionError(errorMessage(caught));
      }
    } finally {
      setBusy(null);
    }
  }

  if (order) {
    return (
      <div role="status" className="surface-card mx-auto max-w-xl space-y-5 p-8 text-center sm:p-10">
        <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden={true} />
        <h2 className="text-2xl font-semibold text-forest-950">Order recorded — no payment is taken in this demo</h2>
        <dl className="grid gap-3 rounded-xl bg-forest-50 p-5 text-left text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-text-subtle">Order number</dt>
            <dd className="break-all font-semibold text-forest-950">{order.id}</dd>
          </div>
          <div>
            <dt className="text-text-subtle">Total</dt>
            <dd className="font-semibold text-forest-950">{formatMoney(order.totalCents, order.currency)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap justify-center gap-3">
          <Button to="/account?tab=orders">View your orders</Button>
          <Button to="/marketplace" variant="outline">
            Keep browsing
          </Button>
        </div>
      </div>
    );
  }

  if (loadError) return <ErrorState message={loadError} onRetry={() => setAttempt((previous) => previous + 1)} />;
  if (!cart) return <LoadingState label="Loading your cart…" />;
  if (cart.items.length === 0) {
    return (
      <EmptyState icon={ShoppingBag} title="Your cart is empty">
        {actionError && (
          <p role="alert" className="text-sm text-error-strong">
            {actionError}
          </p>
        )}
        <Button to="/marketplace" variant="outline" size="sm">
          Browse the marketplace
        </Button>
      </EmptyState>
    );
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <ul className="surface-card divide-y divide-divider">
        {cart.items.map((line) => (
          <li key={line.product.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
            <div className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-forest-100 text-forest-400">
              <Sprout className="size-6" strokeWidth={1.5} aria-hidden={true} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="break-words font-semibold text-forest-950">{line.product.name}</p>
              <p className="text-sm text-text-secondary">{formatMoney(line.product.priceCents, cart.currency)} each</p>
              {!line.available && (
                <Badge variant="warning" dot>
                  No longer available — not included in subtotal
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center rounded-lg border border-border" role="group" aria-label={`Quantity of ${line.product.name}`}>
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={busy !== null || line.quantity <= 1}
                  onClick={() => setQuantity(line.product.id, line.quantity - 1)}
                  className="flex size-9 cursor-pointer items-center justify-center rounded-l-lg text-forest-800 hover:bg-forest-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="size-4" aria-hidden={true} />
                </button>
                <span className="w-9 text-center text-sm font-semibold" aria-live="polite">
                  {line.quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={busy !== null || line.quantity >= 99}
                  onClick={() => setQuantity(line.product.id, line.quantity + 1)}
                  className="flex size-9 cursor-pointer items-center justify-center rounded-r-lg text-forest-800 hover:bg-forest-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="size-4" aria-hidden={true} />
                </button>
              </div>
              <p className="w-20 text-right font-semibold text-forest-950">
                {formatMoney(line.lineTotalCents, cart.currency)}
              </p>
              <Button
                variant="ghost"
                size="icon"
                icon={Trash2}
                aria-label={`Remove ${line.product.name}`}
                disabled={busy !== null}
                onClick={() => remove(line.product.id)}
              />
            </div>
          </li>
        ))}
      </ul>

      <aside className="surface-card space-y-5 p-6" aria-label="Order summary">
        <div className="flex items-center justify-between text-sm">
          <span className="text-text-secondary">
            Subtotal ({cart.itemCount} {cart.itemCount === 1 ? "item" : "items"})
          </span>
          <span className="text-lg font-semibold text-forest-950">{formatMoney(cart.subtotalCents, cart.currency)}</span>
        </div>
        <p className="text-xs leading-5 text-text-subtle">
          This is a demo store: placing an order records it, but no payment is taken and nothing ships.
        </p>
        {cart.hasUnavailableItems && (
          <p className="text-sm text-warning-strong">Remove unavailable items to place your order.</p>
        )}
        {actionError && (
          <p role="alert" className="text-sm text-error-strong">
            {actionError}
          </p>
        )}
        <Button
          fullWidth
          onClick={placeOrder}
          disabled={busy !== null || cart.itemCount === 0 || cart.hasUnavailableItems}
        >
          {busy === "order" ? "Placing order…" : "Place order"}
        </Button>
      </aside>
    </div>
  );
};
