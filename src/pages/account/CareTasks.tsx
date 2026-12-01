import React, { useId, useState } from "react";
import { Check, Plus } from "lucide-react";
import { api, errorMessage, formatDate, query } from "../../lib/api";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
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
  type CareTask,
  type CareTaskType,
  type ListMeta,
} from "./shared";

export const TASK_TYPES: { value: CareTaskType; label: string }[] = [
  { value: "WATERING", label: "Watering" },
  { value: "FERTILIZING", label: "Fertilizing" },
  { value: "PRUNING", label: "Pruning" },
  { value: "REPOTTING", label: "Repotting" },
  { value: "PEST_CHECK", label: "Pest check" },
  { value: "OTHER", label: "Other" },
];
const typeLabel = (type: CareTaskType) => TASK_TYPES.find((item) => item.value === type)?.label ?? type;

type Status = "pending" | "completed" | "all";
const STATUS_OPTIONS: { value: Status; label: string }[] = [
  { value: "pending", label: "To do" },
  { value: "completed", label: "Done" },
  { value: "all", label: "All" },
];
type TaskList = { tasks: CareTask[]; meta: ListMeta };

/** One care task with an inline "complete with optional note" step. */
export function TaskItem({ task, showPlant, onChanged }: { task: CareTask; showPlant?: boolean; onChanged: () => void }) {
  const noteId = useId();
  const [completing, setCompleting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const overdue = !task.completedAt && task.dueAt !== null && new Date(task.dueAt) < new Date();

  async function complete(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const trimmed = note.trim();
      await api(`/plants/${task.plantId}/care-tasks/${task.id}/complete`, { body: trimmed ? { note: trimmed } : {} });
      setCompleting(false);
      onChanged();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-border bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info">{typeLabel(task.type)}</Badge>
            {task.completedAt ? (
              <Badge variant="success" dot={true}>Done</Badge>
            ) : overdue ? (
              <Badge variant="warning" dot={true}>Overdue</Badge>
            ) : null}
          </div>
          <p className="break-words text-sm font-semibold text-forest-950">{task.title}</p>
          <p className="text-xs text-text-subtle">
            {showPlant && task.plant ? <>For {task.plant.name}. </> : null}
            {task.completedAt ? `Completed ${formatDate(task.completedAt)}` : task.dueAt ? `Due ${formatDate(task.dueAt)}` : "No due date"}
          </p>
          {task.notes && <p className="whitespace-pre-line break-words text-sm text-text-secondary">{task.notes}</p>}
          {task.completionNote && (
            <p className="whitespace-pre-line break-words text-sm text-text-secondary">Completion note: {task.completionNote}</p>
          )}
        </div>
        {!task.completedAt && !completing && (
          <Button type="button" variant="secondary" size="sm" icon={Check} onClick={() => setCompleting(true)}>
            Complete
          </Button>
        )}
      </div>
      {completing && (
        <form onSubmit={complete} className="mt-3 space-y-3 border-t border-divider pt-3">
          <div>
            <label htmlFor={noteId} className={labelClass}>
              Completion note (optional)
            </label>
            <textarea id={noteId} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} className={inputClass} />
          </div>
          <FormMessage error={error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? "Saving…" : "Mark as done"}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setCompleting(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Care tasks across all plants (the "Care tasks" tab). */
export function CareTasksTab() {
  const [status, setStatus] = useState<Status>("pending");
  const [offset, setOffset] = useState(0);
  const result = useApi<TaskList>(`/care-tasks${query({ status, limit: PAGE_SIZE, offset })}`);

  return (
    <div className="space-y-5">
      <PanelHeading
        title="Care tasks"
        description="Tasks you added to your plants. Add new ones from a plant in My plants."
        action={
          <FilterGroup
            label="Show tasks"
            options={STATUS_OPTIONS}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setOffset(0);
            }}
          />
        }
      />
      <Async result={result} loadingLabel="Loading care tasks…">
        {({ tasks, meta }) =>
          tasks.length === 0 ? (
            <EmptyState title={status === "completed" ? "No completed tasks yet" : "Nothing to do right now"}>
              Open a plant in My plants and add a task such as watering or repotting.
            </EmptyState>
          ) : (
            <>
              <ul className="space-y-3">
                {tasks.map((task) => (
                  <TaskItem key={task.id} task={task} showPlant={true} onChanged={result.reload} />
                ))}
              </ul>
              <Pager meta={meta} onChange={setOffset} />
            </>
          )
        }
      </Async>
    </div>
  );
}

/** Expandable care tasks for one plant, with an add form. */
export function PlantCareTasks({ plantId, plantName }: { plantId: string; plantName: string }) {
  const ids = { title: useId(), type: useId(), due: useId(), notes: useId() };
  const [offset, setOffset] = useState(0);
  const result = useApi<TaskList>(`/plants/${plantId}/care-tasks${query({ status: "all", limit: PAGE_SIZE, offset })}`);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<CareTaskType>("WATERING");
  const [due, setDue] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ success?: string; error?: string }>({});

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage({});
    try {
      await api(`/plants/${plantId}/care-tasks`, {
        body: { title: title.trim(), type, notes: optional(notes), dueAt: due ? new Date(due).toISOString() : null },
      });
      setTitle("");
      setDue("");
      setNotes("");
      setMessage({ success: "Task added." });
      setOffset(0);
      result.reload();
    } catch (requestError) {
      setMessage({ error: errorMessage(requestError) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 border-t border-divider pt-4">
      <form onSubmit={create} className="space-y-3 rounded-xl bg-sand/50 p-4" aria-label={`Add a care task for ${plantName}`}>
        <p className="text-sm font-semibold text-forest-950">Add a care task</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={ids.title} className={labelClass}>
              Task
            </label>
            <input id={ids.title} required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} placeholder="e.g. Water thoroughly" className={inputClass} />
          </div>
          <div>
            <label htmlFor={ids.type} className={labelClass}>
              Type
            </label>
            <select id={ids.type} value={type} onChange={(e) => setType(e.target.value as CareTaskType)} disabled={busy} className={inputClass}>
              {TASK_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.due} className={labelClass}>
              Due (optional)
            </label>
            <input id={ids.due} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} disabled={busy} className={inputClass} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={ids.notes} className={labelClass}>
              Notes (optional)
            </label>
            <textarea id={ids.notes} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={busy} className={inputClass} />
          </div>
        </div>
        <FormMessage {...message} />
        <Button type="submit" size="sm" icon={Plus} disabled={busy || !title.trim()}>
          {busy ? "Adding…" : "Add task"}
        </Button>
      </form>

      <Async result={result} loadingLabel="Loading tasks…">
        {({ tasks, meta }) =>
          tasks.length === 0 ? (
            <EmptyState title="No care tasks for this plant yet">Use the form above to add the first one.</EmptyState>
          ) : (
            <>
              <ul className="space-y-3">
                {tasks.map((task) => (
                  <TaskItem key={task.id} task={task} onChanged={result.reload} />
                ))}
              </ul>
              <Pager meta={meta} onChange={setOffset} />
            </>
          )
        }
      </Async>
    </div>
  );
}
