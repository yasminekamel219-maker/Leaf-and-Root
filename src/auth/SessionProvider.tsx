import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type User = { id: string; name: string; email: string };
type AuthPayload = { email: string; password: string; name?: string };
type Session =
  | { status: "checking" | "guest" | "unavailable" }
  | { status: "authenticated"; user: User };

type SessionContextValue = {
  session: Session;
  authenticate: (path: "login" | "register", payload: AuthPayload) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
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
        const response = await authRequest("me", { signal: controller.signal });
        const next: Session =
          response.status === 401
            ? { status: "guest" }
            : { status: "authenticated", user: await readUser(response) };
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
    setSession({ status: "authenticated", user: await readUser(response) });
  }

  async function signOut() {
    const response = await authRequest("logout", { method: "POST" });
    if (!response.ok && response.status !== 401) throw new Error("Unable to sign out.");
    setSession({ status: "guest" });
  }

  function retry() {
    setSession({ status: "checking" });
    setAttempt((previous) => previous + 1);
  }

  return (
    <SessionContext.Provider value={{ session, authenticate, signOut, retry }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("SessionProvider is required");
  return context;
}
