import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type User = { id: string; name: string; email: string };
type AuthPayload = { email: string; password: string; name?: string };
type Session =
  | { status: "checking" | "guest" | "unavailable" }
  | { status: "authenticated"; user: User; isAdmin: boolean };

type SessionContextValue = {
  session: Session;
  authenticate: (path: "login" | "register", payload: AuthPayload) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
  /** Re-reads the session from the server (e.g. after a password change rotated the cookie). */
  refresh: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

function authRequest(path: string, init: RequestInit = {}) {
  return fetch(`/api/v1/auth/${path}`, { ...init, credentials: "same-origin", cache: "no-store" });
}

async function readUser(response: Response): Promise<User> {
  const body = (await response.json().catch(() => null)) as {
    data?: { user?: User };
    error?: { message?: string };
  } | null;
  const user = body?.data?.user;
  if (!response.ok || !user) {
    throw new Error(
      body?.error?.message ?? "We could not complete your request. Please try again.",
    );
  }
  return { id: user.id, name: user.name, email: user.email };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function restoreSession() {
      try {
        // /auth/session answers 200 for anonymous visitors too, so a guest page load logs no error.
        const response = await authRequest("session", { signal: controller.signal });
        if (!response.ok) throw new Error("session check failed");
        const body = (await response.json()) as { data: { user: User | null; isAdmin: boolean } };
        const { user, isAdmin } = body.data;
        const next: Session = user
          ? { status: "authenticated", user: { id: user.id, name: user.name, email: user.email }, isAdmin }
          : { status: "guest" };
        if (!controller.signal.aborted) setSession(next);
      } catch {
        if (!controller.signal.aborted) setSession({ status: "unavailable" });
      }
    }
    void restoreSession();
    return () => controller.abort();
  }, [attempt]);

  async function authenticate(path: "login" | "register", payload: AuthPayload) {
    const response = await authRequest(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await readUser(response);
    // Re-read through /auth/session so isAdmin is known right after signing in.
    setAttempt((previous) => previous + 1);
  }

  async function signOut() {
    const response = await authRequest("logout", { method: "POST" });
    if (!response.ok && response.status !== 401) throw new Error("Unable to sign out.");
    setSession({ status: "guest" });
  }

  function refresh() {
    setAttempt((previous) => previous + 1);
  }

  function retry() {
    setSession({ status: "checking" });
    setAttempt((previous) => previous + 1);
  }

  return (
    <SessionContext.Provider value={{ session, authenticate, signOut, retry, refresh }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("SessionProvider is required");
  return context;
}
