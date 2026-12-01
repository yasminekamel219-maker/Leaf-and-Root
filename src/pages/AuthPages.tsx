import React, { useState } from "react";
import { Link } from "react-router";
import { Button } from "../components/ui/Button";
import { Badge } from "../components/ui/Badge";
import { Check, ShieldCheck } from "lucide-react";
import { useSession } from "../auth/SessionProvider";

function SessionCheck() {
  const { session, retry } = useSession();
  if (session.status === "checking") {
    return (
      <p role="status" className="text-sm text-text-secondary">
        Checking your session…
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p role="alert" className="text-sm text-error-strong">
        We couldn’t check your session.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

export const LoginPage: React.FC = () => {
  const { session, authenticate } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      await authenticate("login", { email, password });
      setPassword("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to sign in.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main id="main-content" className="section-space flex items-center justify-center min-h-[75vh]">
      <div className="container-shell max-w-md w-full">
        <div className="surface-card p-8 sm:p-10 space-y-6">
          <div className="text-center space-y-2">
            <Badge variant="info">Account access</Badge>
            <h1 className="text-2xl font-semibold text-forest-950">
              Welcome back to Leaf &amp; Root
            </h1>
            {session.status !== "authenticated" && (
              <p className="text-xs text-text-secondary">
                Sign in to review your saved plants, schedules, and care logs.
              </p>
            )}
          </div>

          {session.status === "authenticated" ? (
            <div className="p-5 bg-success-soft border border-success-border rounded-xl text-center text-xs text-success-strong space-y-3">
              <Check className="size-6 mx-auto text-success-strong" />
              <p className="font-semibold text-sm">Welcome back!</p>
              <p>You’re signed in as {session.user.name}.</p>
              <Button to="/plant-care-ai" size="sm" fullWidth={true}>
                Go to Plant Care &amp; AI
              </Button>
            </div>
          ) : session.status === "guest" ? (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label htmlFor="login-email" className="font-semibold block mb-1 text-forest-950">Email Address</label>
                <input
                  id="login-email"
                  autoComplete="username"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100"
                />
              </div>

              <div>
                {/* No password reset exists yet (needs an email provider), so there is no "Forgot?" link. */}
                <label htmlFor="login-password" className="font-semibold block mb-1 text-forest-950">
                  Password
                </label>
                <input
                  id="login-password"
                  autoComplete="current-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-error/30 bg-error/5 p-3 text-error-strong"
                >
                  {error}
                </p>
              )}

              <Button type="submit" fullWidth={true} size="lg" disabled={isSubmitting}>
                {isSubmitting ? "Signing in…" : "Sign in to your account"}
              </Button>

              <p className="text-center text-text-subtle pt-2">
                Don&apos;t have an account yet?{" "}
                <Link to="/signup" className="text-forest-800 font-semibold hover:underline">
                  Sign up free
                </Link>
              </p>
            </form>
          ) : (
            <SessionCheck />
          )}
        </div>
      </div>
    </main>
  );
};

export const SignupPage: React.FC = () => {
  const { session, authenticate } = useSession();
  const [submitted, setSubmitted] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      await authenticate("register", { name, email, password });
      setSubmitted(true);
      setPassword("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create account.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main id="main-content" className="section-space flex items-center justify-center min-h-[75vh]">
      <div className="container-shell max-w-md w-full">
        <div className="surface-card p-8 sm:p-10 space-y-6">
          <div className="text-center space-y-2">
            <Badge variant="success">Free registration</Badge>
            <h1 className="text-2xl font-semibold text-forest-950">Start your plant collection</h1>
            <p className="text-xs text-text-secondary">
              Create your free Leaf &amp; Root account to save plants and build personalized
              schedules.
            </p>
          </div>

          {session.status === "authenticated" ? (
            <div className="p-5 bg-success-soft border border-success-border rounded-xl text-center text-xs text-success-strong space-y-3">
              <Check className="size-6 mx-auto text-success-strong" />
              <p className="font-semibold text-sm">
                {submitted ? "Account created successfully!" : "You’re already signed in"}
              </p>
              <p>You’re signed in as {session.user.name}.</p>
              <Button to="/plant-care-ai" size="sm" fullWidth={true}>
                Open Plant Care &amp; AI
              </Button>
            </div>
          ) : session.status === "guest" ? (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label htmlFor="signup-name" className="font-semibold block mb-1 text-forest-950">Your Full Name</label>
                <input
                  id="signup-name"
                  autoComplete="name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Jordan Miller"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100"
                />
              </div>

              <div>
                <label htmlFor="signup-email" className="font-semibold block mb-1 text-forest-950">Email Address</label>
                <input
                  id="signup-email"
                  autoComplete="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100"
                />
              </div>

              <div>
                <label htmlFor="signup-password" className="font-semibold block mb-1 text-forest-950">Password</label>
                <input
                  id="signup-password"
                  autoComplete="new-password"
                  type="password"
                  required
                  minLength={10}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-white text-sm focus:border-forest-600 focus:outline-none focus:ring-3 focus:ring-forest-100"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-error/30 bg-error/5 p-3 text-error-strong"
                >
                  {error}
                </p>
              )}

              <Button type="submit" fullWidth={true} size="lg" disabled={isSubmitting}>
                {isSubmitting ? "Creating account…" : "Create Free Account"}
              </Button>

              <div className="pt-2 flex items-center justify-center gap-1.5 text-text-subtle text-[11px]">
                <ShieldCheck className="size-3.5 text-forest-600" />
                <span>No credit card required. Free for up to 10 plants.</span>
              </div>

              <p className="text-center text-text-subtle pt-2">
                Already have an account?{" "}
                <Link to="/login" className="text-forest-800 font-semibold hover:underline">
                  Sign in
                </Link>
              </p>
            </form>
          ) : (
            <SessionCheck />
          )}
        </div>
      </div>
    </main>
  );
};
