import React, { useId, useState } from "react";
import { LogOut, MonitorSmartphone } from "lucide-react";
import { ApiError, api, errorMessage, formatDate } from "../../lib/api";
import { useSession } from "../../auth/SessionProvider";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Async, EmptyState, FormMessage, PanelHeading, inputClass, labelClass, useApi } from "./shared";

type Message = { success?: string; error?: string };
type SessionInfo = { id: string; createdAt: string; expiresAt: string; current: boolean };

function ProfileForm({ name: currentName }: { name: string }) {
  const { refresh } = useSession();
  const nameId = useId();
  const [name, setName] = useState(currentName);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>({});

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage({});
    try {
      await api("/users/me", { method: "PATCH", body: { name: name.trim() } });
      setMessage({ success: "Name updated." });
      refresh();
    } catch (requestError) {
      setMessage({ error: errorMessage(requestError) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface-card space-y-4 p-5 sm:p-6" aria-labelledby="profile-heading">
      <h3 id="profile-heading" className="text-base font-semibold text-forest-950">
        Profile
      </h3>
      <div>
        <label htmlFor={nameId} className={labelClass}>
          Your name
        </label>
        <input id={nameId} required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} className={inputClass} />
      </div>
      <FormMessage {...message} />
      <Button type="submit" disabled={busy || name.trim().length < 2 || name.trim() === currentName}>
        {busy ? "Saving…" : "Save name"}
      </Button>
    </form>
  );
}

function PasswordForm({ onChanged }: { onChanged: () => void }) {
  const { session, refresh } = useSession();
  const email = session.status === "authenticated" ? session.user.email : "";
  const ids = { current: useId(), next: useId(), confirm: useId(), hint: useId() };
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>({});

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (next !== confirm) return setMessage({ error: "The new passwords do not match." });
    if (next === current) return setMessage({ error: "Choose a new password that is different from the current one." });
    setBusy(true);
    setMessage({});
    try {
      await api<{ revokedSessions: number }>("/auth/password", { body: { currentPassword: current, newPassword: next } });
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage({ success: "Password changed. You stay signed in here and every other device was signed out." });
      // The server replaced every session, including this one, and set a new cookie.
      refresh();
      onChanged();
    } catch (requestError) {
      setMessage({
        error:
          requestError instanceof ApiError && requestError.code === "INVALID_CURRENT_PASSWORD"
            ? requestError.message || "Your current password is incorrect."
            : errorMessage(requestError),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface-card space-y-4 p-5 sm:p-6" aria-labelledby="password-heading">
      {/* Lets password managers attach the new password to this account. */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <h3 id="password-heading" className="text-base font-semibold text-forest-950">
        Change password
      </h3>
      <div>
        <label htmlFor={ids.current} className={labelClass}>
          Current password
        </label>
        <input id={ids.current} type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} disabled={busy} className={inputClass} />
      </div>
      <div>
        <label htmlFor={ids.next} className={labelClass}>
          New password
        </label>
        <input
          id={ids.next}
          type="password"
          required
          minLength={10}
          maxLength={128}
          autoComplete="new-password"
          aria-describedby={ids.hint}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          disabled={busy}
          className={inputClass}
        />
        <p id={ids.hint} className="mt-1 text-xs text-text-subtle">
          At least 10 characters. Changing it signs out all your other devices.
        </p>
      </div>
      <div>
        <label htmlFor={ids.confirm} className={labelClass}>
          Confirm new password
        </label>
        <input id={ids.confirm} type="password" required minLength={10} maxLength={128} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={busy} className={inputClass} />
      </div>
      <FormMessage {...message} />
      <Button type="submit" disabled={busy}>
        {busy ? "Changing password…" : "Change password"}
      </Button>
    </form>
  );
}

function SessionsCard({ result }: { result: ReturnType<typeof useApi<{ sessions: SessionInfo[] }>> }) {
  const { refresh } = useSession();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCurrent, setConfirmCurrent] = useState(false);
  const [message, setMessage] = useState<Message>({});

  async function revoke(session: SessionInfo) {
    setBusyId(session.id);
    setMessage({});
    try {
      await api(`/auth/sessions/${session.id}`, { method: "DELETE" });
      // Revoking this device's session signs you out; refresh() then shows the signed-out view.
      if (session.current) return refresh();
      setMessage({ success: "That device was signed out." });
      result.reload();
    } catch (requestError) {
      setMessage({ error: errorMessage(requestError) });
    } finally {
      setBusyId(null);
    }
  }

  async function revokeOthers() {
    setBusyId("others");
    setMessage({});
    try {
      const { revoked } = await api<{ revoked: number }>("/auth/sessions/revoke-others", { method: "POST" });
      setMessage({ success: revoked === 0 ? "No other devices were signed in." : `Signed out ${revoked} other ${revoked === 1 ? "device" : "devices"}.` });
      // Every session was replaced, including this one (new cookie).
      refresh();
      result.reload();
    } catch (requestError) {
      setMessage({ error: errorMessage(requestError) });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="surface-card space-y-4 p-5 sm:p-6" aria-labelledby="sessions-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 id="sessions-heading" className="text-base font-semibold text-forest-950">
            Signed-in devices
          </h3>
          <p className="text-sm text-text-secondary">Sign out any device you do not recognise.</p>
        </div>
        <Button type="button" variant="outline" size="sm" icon={LogOut} disabled={busyId !== null} onClick={() => void revokeOthers()}>
          {busyId === "others" ? "Signing out…" : "Sign out all other devices"}
        </Button>
      </div>
      <FormMessage {...message} />
      <Async result={result} loadingLabel="Loading signed-in devices…">
        {({ sessions }) =>
          sessions.length === 0 ? (
            <EmptyState title="No active sessions found" />
          ) : (
            <ul className="divide-y divide-divider">
              {sessions.map((session) => (
                <li key={session.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <MonitorSmartphone className="mt-0.5 size-5 shrink-0 text-forest-600" strokeWidth={1.8} aria-hidden={true} />
                    <div className="min-w-0 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-forest-950">
                        Signed in {formatDate(session.createdAt)}
                        {session.current && <Badge variant="success">This device</Badge>}
                      </p>
                      <p className="text-xs text-text-subtle">Expires {formatDate(session.expiresAt)}</p>
                    </div>
                  </div>
                  {session.current && confirmCurrent ? (
                    <div role="alertdialog" aria-label="Sign out this device?" className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-error-strong">This signs you out here.</span>
                      <Button type="button" variant="destructive" size="sm" disabled={busyId !== null} onClick={() => void revoke(session)}>
                        Sign out
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmCurrent(false)}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyId !== null}
                      onClick={() => (session.current ? setConfirmCurrent(true) : void revoke(session))}
                    >
                      {busyId === session.id ? "Signing out…" : "Sign out"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Async>
    </section>
  );
}

export function SecurityTab({ name }: { name: string }) {
  const sessions = useApi<{ sessions: SessionInfo[] }>("/auth/sessions");
  return (
    <div className="space-y-6">
      <PanelHeading title="Profile & security" description="Update your name, change your password and manage signed-in devices." />
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <ProfileForm name={name} />
        <PasswordForm onChanged={sessions.reload} />
      </div>
      <SessionsCard result={sessions} />
    </div>
  );
}
