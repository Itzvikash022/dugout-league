"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ArrowLeft } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Step = "identifier" | "register" | "pin";

export default function AuthPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("identifier");
  const [identifier, setIdentifier] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [pin, setPin] = useState("");
  const [existingName, setExistingName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ ok: boolean; user: { _id: string } | null }>("/api/auth/me")
      .then((res) => {
        if (res.user) router.replace("/leagues");
      })
      .catch(() => {});
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const payload: Record<string, string> = { identifier: identifier.trim().toLowerCase() };
      if (step === "register") payload.displayName = displayName.trim();
      if (step === "pin") payload.pin = pin.trim();

      const res = await apiFetch<{
        ok: boolean;
        step?: Step | "done";
        name?: string;
        message?: string;
      }>("/api/auth/continue", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        setError(res.message ?? "Could not sign in. Check your details and try again.");
        if (res.step === "pin") setStep("pin");
        if (res.step === "register") setStep("register");
        return;
      }

      if (res.step === "register") {
        setStep("register");
        return;
      }
      if (res.step === "pin") {
        setExistingName(res.name ?? identifier);
        setStep("pin");
        return;
      }
      router.replace("/leagues");
    } catch (err) {
      setError((err as Error).message || "Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-main">
          <ArrowLeft className="h-4 w-4" /> Home
        </Link>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 mb-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary font-display text-lg font-bold text-white">
              DL
            </span>
            <span className="font-display text-2xl font-bold tracking-tight">Dugout League</span>
          </div>
          <h1 className="font-display text-4xl font-bold leading-tight">
            {step === "identifier"
              ? "Sign in to your group"
              : step === "register"
              ? "Pick a display name"
              : `Welcome back, ${existingName}`}
          </h1>
          <p className="text-sm text-text-muted">
            {step === "identifier"
              ? "Enter your email or username to continue. No password needed."
              : step === "register"
              ? "Looks like you are new here. Choose how friends see you."
              : "Enter your optional PIN to unlock this account."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="identifier" className="text-xs font-medium text-text-muted">
              Email or username
            </label>
            <input
              id="identifier"
              type="text"
              autoComplete="username"
              autoFocus={step === "identifier"}
              disabled={step !== "identifier"}
              required
              minLength={2}
              maxLength={80}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g. rohit or rohit@email.com"
              className="input-field disabled:opacity-60"
            />
          </div>

          {step === "register" && (
            <div className="space-y-1.5">
              <label htmlFor="displayName" className="text-xs font-medium text-text-muted">
                Display name
              </label>
              <input
                id="displayName"
                type="text"
                autoFocus
                required
                minLength={2}
                maxLength={24}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="2 to 24 characters"
                className="input-field"
              />
            </div>
          )}

          {step === "pin" && (
            <div className="space-y-1.5">
              <label htmlFor="pin" className="text-xs font-medium text-text-muted">
                PIN
              </label>
              <input
                id="pin"
                type="password"
                inputMode="numeric"
                autoFocus
                required
                pattern="\d{4,6}"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                placeholder="4 to 6 digits"
                className="input-field font-mono tracking-widest"
              />
            </div>
          )}

          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : step === "register" ? "Create account" : "Continue"}
          </button>

          {step !== "identifier" && (
            <button
              type="button"
              onClick={() => {
                setStep("identifier");
                setError(null);
                setPin("");
                setDisplayName("");
              }}
              className="w-full text-center text-xs text-text-dim hover:text-text-main"
            >
              Use a different email or username
            </button>
          )}
        </form>
      </div>
    </main>
  );
}
