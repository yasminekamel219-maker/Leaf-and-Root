import React, { useRef } from "react";
import { useSearchParams } from "react-router";
import { LayoutDashboard, LogIn } from "lucide-react";
import { useSession } from "../../auth/SessionProvider";
import { Button } from "../../components/ui/Button";
import { NotificationsTab, OrdersTab, OverviewTab } from "./ActivityTabs";
import { CareTasksTab } from "./CareTasks";
import { PlantsTab } from "./PlantsTab";
import { SecurityTab } from "./SecurityTab";
import { ErrorState, LoadingState } from "./shared";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "plants", label: "My plants" },
  { id: "care", label: "Care tasks" },
  { id: "orders", label: "Orders" },
  { id: "notifications", label: "Notifications" },
  { id: "security", label: "Profile & security" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function Tabs({ active, onSelect }: { active: TabId; onSelect: (id: TabId) => void }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const last = TABS.length - 1;
    const target =
      event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (target === null) return;
    event.preventDefault();
    onSelect(TABS[target].id);
    refs.current[TABS[target].id]?.focus();
  }

  return (
    <div role="tablist" aria-label="Account sections" className="flex gap-1 overflow-x-auto border-b border-divider">
      {TABS.map((tab, index) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              refs.current[tab.id] = element;
            }}
            id={`account-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`account-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`cursor-pointer whitespace-nowrap border-b-2 px-3 pb-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200 ${
              selected ? "border-forest-600 text-forest-950" : "border-transparent text-text-subtle hover:text-forest-950"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export const AccountPage: React.FC = () => {
  const { session, retry } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const active: TabId = TABS.find((tab) => tab.id === requested)?.id ?? "overview";

  let content: React.ReactNode = null;
  if (session.status === "checking") {
    content = <LoadingState label="Checking your session…" />;
  } else if (session.status === "unavailable") {
    content = <ErrorState message="We could not check your session. The server may be unavailable." onRetry={retry} />;
  } else if (session.status === "guest") {
    content = (
      <div className="surface-card mx-auto max-w-md space-y-5 p-8 text-center sm:p-10">
        <h1 className="text-2xl font-semibold text-forest-950">Sign in to see your account</h1>
        <p className="text-sm text-text-secondary">Your plants, care tasks, orders and notifications live here once you sign in.</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button to="/login" icon={LogIn}>
            Sign in
          </Button>
          <Button to="/signup" variant="outline">
            Create an account
          </Button>
        </div>
      </div>
    );
  } else if (session.status === "authenticated") {
    const { user, isAdmin } = session;
    content = (
      <div className="space-y-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="section-title break-words">Hello, {user.name}</h1>
            <p className="mt-2 break-words text-sm text-text-secondary">{user.email}</p>
          </div>
          {isAdmin && (
            <Button to="/admin" variant="outline" icon={LayoutDashboard}>
              Admin dashboard
            </Button>
          )}
        </header>

        <Tabs active={active} onSelect={(id) => setSearchParams({ tab: id }, { replace: true })} />

        <div id={`account-panel-${active}`} role="tabpanel" aria-labelledby={`account-tab-${active}`} tabIndex={0} className="focus-visible:outline-none">
          {active === "overview" && <OverviewTab />}
          {active === "plants" && <PlantsTab />}
          {active === "care" && <CareTasksTab />}
          {active === "orders" && <OrdersTab />}
          {active === "notifications" && <NotificationsTab />}
          {active === "security" && <SecurityTab name={user.name} />}
        </div>
      </div>
    );
  }

  return (
    <main id="main-content" className="section-space">
      <div className="container-shell">{content}</div>
    </main>
  );
};
