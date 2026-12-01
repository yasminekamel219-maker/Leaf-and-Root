import React, { useId, useState } from "react";
import { ChevronDown, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { api, errorMessage, formatDate, query } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { PlantCareTasks } from "./CareTasks";
import {
  Async,
  EmptyState,
  FilterGroup,
  FormMessage,
  PAGE_SIZE,
  Pager,
  PanelHeading,
  inputClass,
  labelClass,
  optional,
  useApi,
  type ListMeta,
  type Plant,
} from "./shared";

type PlantList = { plants: Plant[]; meta: ListMeta };
type Fields = { name: string; species: string; location: string; notes: string };
const toFields = (plant?: Plant): Fields => ({
  name: plant?.name ?? "",
  species: plant?.species ?? "",
  location: plant?.location ?? "",
  notes: plant?.notes ?? "",
});
const toBody = (fields: Fields) => ({
  name: fields.name.trim(),
  species: optional(fields.species),
  location: optional(fields.location),
  notes: optional(fields.notes),
});

/** Shared create/edit form body. */
function PlantFields({ fields, setFields, disabled }: { fields: Fields; setFields: (fields: Fields) => void; disabled: boolean }) {
  const ids = { name: useId(), species: useId(), location: useId(), notes: useId() };
  const set = (key: keyof Fields) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFields({ ...fields, [key]: event.target.value });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={ids.name} className={labelClass}>
          Plant name
        </label>
        <input id={ids.name} required maxLength={80} value={fields.name} onChange={set("name")} disabled={disabled} placeholder="e.g. Living room monstera" className={inputClass} />
      </div>
      <div>
        <label htmlFor={ids.species} className={labelClass}>
          Species (optional)
        </label>
        <input id={ids.species} maxLength={120} value={fields.species} onChange={set("species")} disabled={disabled} placeholder="e.g. Monstera deliciosa" className={inputClass} />
      </div>
      <div>
        <label htmlFor={ids.location} className={labelClass}>
          Location (optional)
        </label>
        <input id={ids.location} maxLength={80} value={fields.location} onChange={set("location")} disabled={disabled} placeholder="e.g. East window" className={inputClass} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={ids.notes} className={labelClass}>
          Notes (optional)
        </label>
        <textarea id={ids.notes} rows={3} maxLength={1000} value={fields.notes} onChange={set("notes")} disabled={disabled} className={inputClass} />
      </div>
    </div>
  );
}

function CreatePlantForm({ onCreated }: { onCreated: () => void }) {
  const [fields, setFields] = useState<Fields>(toFields());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ success?: string; error?: string }>({});

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage({});
    try {
      await api("/plants", { body: toBody(fields) });
      setMessage({ success: `${fields.name.trim()} was added to your plants.` });
      setFields(toFields());
      onCreated();
    } catch (requestError) {
      setMessage({ error: errorMessage(requestError) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface-card space-y-4 p-5 sm:p-6" aria-labelledby="add-plant-heading">
      <h3 id="add-plant-heading" className="text-base font-semibold text-forest-950">
        Add a plant
      </h3>
      <PlantFields fields={fields} setFields={setFields} disabled={busy} />
      <FormMessage {...message} />
      <Button type="submit" icon={Plus} disabled={busy || !fields.name.trim()}>
        {busy ? "Adding…" : "Add plant"}
      </Button>
    </form>
  );
}

function PlantRow({ plant, onChanged }: { plant: Plant; onChanged: () => void }) {
  const tasksId = useId();
  const [mode, setMode] = useState<"view" | "edit" | "confirm-delete">("view");
  const [fields, setFields] = useState<Fields>(toFields(plant));
  const [showTasks, setShowTasks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ success?: string; error?: string }>({});

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage({});
    try {
      await action();
      setMode("view");
      setMessage({ success });
      onChanged();
    } catch (requestError) {
      setMessage({ error: errorMessage(requestError) });
    } finally {
      setBusy(false);
    }
  }

  if (mode === "edit") {
    return (
      <li className="surface-card p-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => api(`/plants/${plant.id}`, { method: "PATCH", body: toBody(fields) }), "Changes saved.");
          }}
          className="space-y-4"
          aria-label={`Edit ${plant.name}`}
        >
          <PlantFields fields={fields} setFields={setFields} disabled={busy} />
          <FormMessage {...message} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy || !fields.name.trim()}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setFields(toFields(plant));
                setMessage({});
                setMode("view");
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="surface-card p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h3 className="break-words text-base font-semibold text-forest-950">{plant.name}</h3>
          {(plant.species || plant.location) && (
            <p className="break-words text-sm text-text-secondary">
              {plant.species && <span className="italic">{plant.species}</span>}
              {plant.species && plant.location && ", "}
              {plant.location}
            </p>
          )}
          {plant.notes && <p className="whitespace-pre-line break-words text-sm text-text-secondary">{plant.notes}</p>}
          <p className="text-xs text-text-subtle">Added {formatDate(plant.createdAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={Pencil}
            onClick={() => {
              setFields(toFields(plant));
              setMessage({});
              setMode("edit");
            }}
          >
            Edit
          </Button>
          <Button type="button" variant="ghost" size="sm" icon={Trash2} onClick={() => setMode("confirm-delete")}>
            Delete
          </Button>
        </div>
      </div>

      {mode === "confirm-delete" && (
        <div role="alertdialog" aria-label={`Delete ${plant.name}?`} className="mt-4 space-y-3 rounded-xl border border-error-border bg-error-soft p-4 text-sm text-error-strong">
          <p>
            Delete {plant.name}? Its care tasks are hidden too. You can restore it later from Recently deleted.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => api(`/plants/${plant.id}`, { method: "DELETE" }), `${plant.name} was deleted.`)}
            >
              {busy ? "Deleting…" : "Delete plant"}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setMode("view")}>
              Keep plant
            </Button>
          </div>
        </div>
      )}
      <div className="mt-3">
        <FormMessage {...message} />
      </div>

      <button
        type="button"
        aria-expanded={showTasks}
        aria-controls={tasksId}
        onClick={() => setShowTasks((value) => !value)}
        className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md text-sm font-semibold text-forest-700 hover:text-forest-950 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-forest-200"
      >
        <ChevronDown className={`size-4 transition ${showTasks ? "rotate-180" : ""}`} aria-hidden={true} />
        Care tasks
      </button>
      <div id={tasksId} hidden={!showTasks} className="mt-3">
        {showTasks && <PlantCareTasks plantId={plant.id} plantName={plant.name} />}
      </div>
    </li>
  );
}

function DeletedPlantRow({ plant, onChanged }: { plant: Plant; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function restore() {
    setBusy(true);
    setError("");
    try {
      await api(`/plants/${plant.id}/restore`, { method: "POST" });
      onChanged();
    } catch (requestError) {
      setError(errorMessage(requestError));
      setBusy(false);
    }
  }

  return (
    <li className="surface-card p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold text-forest-950">{plant.name}</h3>
          <p className="text-xs text-text-subtle">Deleted {formatDate(plant.deletedAt)}</p>
        </div>
        <Button type="button" variant="outline" size="sm" icon={RotateCcw} disabled={busy} onClick={() => void restore()}>
          {busy ? "Restoring…" : "Restore"}
        </Button>
      </div>
      {error && (
        <div className="mt-3">
          <FormMessage error={error} />
        </div>
      )}
    </li>
  );
}

export function PlantsTab() {
  const [view, setView] = useState<"active" | "deleted">("active");
  const [offset, setOffset] = useState(0);
  const deleted = view === "deleted";
  const result = useApi<PlantList>(`/plants${query({ deleted: deleted || undefined, limit: PAGE_SIZE, offset })}`);

  return (
    <div className="space-y-6">
      <PanelHeading
        title="My plants"
        description="Keep a record of each plant and the care it needs."
        action={
          <FilterGroup
            label="Which plants"
            options={[
              { value: "active", label: "My plants" },
              { value: "deleted", label: "Recently deleted" },
            ]}
            value={view}
            onChange={(value) => {
              setView(value);
              setOffset(0);
            }}
          />
        }
      />
      {!deleted && <CreatePlantForm onCreated={result.reload} />}
      <Async result={result} loadingLabel="Loading plants…">
        {({ plants, meta }) =>
          plants.length === 0 ? (
            deleted ? (
              <EmptyState title="No deleted plants">Plants you delete appear here so you can restore them.</EmptyState>
            ) : (
              <EmptyState title="No plants yet">Add your first plant with the form above.</EmptyState>
            )
          ) : (
            <>
              <ul className="space-y-4">
                {plants.map((plant) =>
                  deleted ? (
                    <DeletedPlantRow key={plant.id} plant={plant} onChanged={result.reload} />
                  ) : (
                    <PlantRow key={plant.id} plant={plant} onChanged={result.reload} />
                  ),
                )}
              </ul>
              <Pager meta={meta} onChange={setOffset} />
            </>
          )
        }
      </Async>
    </div>
  );
}
