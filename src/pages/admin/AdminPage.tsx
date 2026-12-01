import React, { useRef, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { ShieldAlert, LogIn } from "lucide-react";
import { query } from "../../lib/api";
import { useSession } from "../../auth/SessionProvider";
import { Button } from "../../components/ui/Button";
import { ORDER_STATUSES, useResource, type Meta, type OrderStatus } from "./shared";
import { CategoriesTab, ProductsTab } from "./CatalogTabs";
import { BlogsTab } from "./BlogsTab";
import { OrdersTab, STATUS_LABEL } from "./OrdersTab";
import { AuditTab, UsersTab } from "./RecordsTabs";

const TABS = [
  { id: "overview", label: "Overview", Panel: OverviewTab },
  { id: "products", label: "Products", Panel: ProductsTab },
  { id: "categories", label: "Categories", Panel: CategoriesTab },
  { id: "blogs", label: "Blog posts", Panel: BlogsTab },
  { id: "orders", label: "Orders", Panel: OrdersTab },
  { id: "users", label: "Users", Panel: UsersTab },
  { id: "audit", label: "Audit log", Panel: AuditTab },
] as const;
type TabId = (typeof TABS)[number]["id"];

export const AdminPage: React.FC = () => {
  return (
    <main id="main-content" className="section-space">
      <div className="container-shell">
        <AdminGate />
      </div>
    </main>
  );
};

function GateCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="surface-card mx-auto max-w-lg space-y-4 p-8 text-center">
      <ShieldAlert className="mx-auto size-8 text-forest-600" strokeWidth={1.6} aria-hidden={true} />
      <h1 className="text-2xl font-semibold text-forest-950">{title}</h1>
      {children}
    </div>
  );
}

function AdminGate() {
  const { session, retry } = useSession();
  if (session.status === "checking") {
    return (
      <p role="status" className="text-center text-sm text-text-secondary">
        Checking your session…
      </p>
    );
  }
  if (session.status === "unavailable") {
    return (
      <GateCard title="We couldn’t check your session">
        <p className="text-sm text-text-secondary">The server did not answer. Check your connection and try again.</p>
        <Button type="button" variant="outline" onClick={retry}>
          Try again
        </Button>
      </GateCard>
    );
  }
  if (session.status !== "authenticated") {
    return (
      <GateCard title="Sign in to manage the store">
        <p className="text-sm text-text-secondary">The dashboard is for Leaf &amp; Root administrators.</p>
        <Button to="/login" icon={LogIn}>
          Sign in
        </Button>
      </GateCard>
    );
  }
  if (!session.isAdmin) {
    return (
      <GateCard title="Administrator access required">
        <p className="text-sm text-text-secondary">
          You’re signed in as {session.user.name}, but this account can’t manage the store.
        </p>
        <Button to="/account" variant="outline">
          Go to your account
        </Button>
      </GateCard>
    );
  }
  return <Dashboard />;
}

function Dashboard() {
  const [params, setParams] = useSearchParams();
  const active: TabId = TABS.find((tab) => tab.id === params.get("tab"))?.id ?? "overview";
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const select = (id: TabId) => setParams({ tab: id });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((tab) => tab.id === active);
    const target =
      event.key === "ArrowRight" ? (index + 1) % TABS.length
      : event.key === "ArrowLeft" ? (index - 1 + TABS.length) % TABS.length
      : event.key === "Home" ? 0
      : event.key === "End" ? TABS.length - 1
      : -1;
    if (target < 0) return;
    event.preventDefault();
    select(TABS[target].id);
    tabRefs.current[TABS[target].id]?.focus();
  };

  const { Panel } = TABS.find((tab) => tab.id === active)!;

  return (
    <div className="space-y-8">
      <div>
        <p className="eyebrow">Store administration</p>
        <h1 className="section-title mt-4">Dashboard</h1>
        <p className="section-copy mt-3">
          Manage the catalogue, blog and orders. Every change is checked by the server and recorded in the audit log.
        </p>
      </div>
      <div
        role="tablist"
        aria-label="Dashboard sections"
        onKeyDown={onKeyDown}
        className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-white p-1.5"
      >
        {TABS.map((tab) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`admin-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`admin-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(tab.id)}
              className={`h-9 rounded-md px-3.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200 ${
                selected ? "bg-forest-600 text-white" : "text-forest-800 hover:bg-forest-100"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`admin-panel-${active}`}
        aria-labelledby={`admin-tab-${active}`}
        tabIndex={0}
        className="focus-visible:outline-none"
      >
        <Panel key={active} />
      </div>
    </div>
  );
}

function StatCard({ path, label, tab }: { path: string; label: string; tab: TabId }) {
  const stat = useResource<{ meta: Meta }>(path);
  return (
    <Link
      to={`?tab=${tab}`}
      className="surface-card block p-5 transition hover:border-forest-400 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200"
    >
      <p className="text-sm text-text-secondary">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-forest-950">
        {stat.error ? (
          <span className="text-sm font-normal text-error-strong">Couldn’t load</span>
        ) : stat.data ? (
          stat.data.meta.total
        ) : (
          <span className="text-text-faint" aria-label="Loading">
            …
          </span>
        )}
      </p>
    </Link>
  );
}

function OverviewTab() {
  return (
    <div className="space-y-8">
      <section aria-labelledby="overview-content" className="space-y-4">
        <h2 id="overview-content" className="text-xl font-semibold text-forest-950">
          Catalogue and content
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard path="/admin/products?limit=1" label="Products (including inactive)" tab="products" />
          <StatCard path="/categories?limit=1" label="Categories" tab="categories" />
          <StatCard path="/admin/users?limit=1" label="Users" tab="users" />
          <StatCard path="/admin/blogs?status=PUBLISHED&limit=1" label="Published posts" tab="blogs" />
          <StatCard path="/admin/blogs?status=DRAFT&limit=1" label="Draft posts" tab="blogs" />
        </div>
      </section>
      <section aria-labelledby="overview-orders" className="space-y-4">
        <h2 id="overview-orders" className="text-xl font-semibold text-forest-950">
          Orders by status
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {ORDER_STATUSES.map((status: OrderStatus) => (
            <StatCard
              key={status}
              path={`/admin/orders${query({ status, limit: 1 })}`}
              label={STATUS_LABEL[status]}
              tab="orders"
            />
          ))}
        </div>
      </section>
    </div>
  );
}
