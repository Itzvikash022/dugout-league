"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  User,
} from "lucide-react";
import { apiFetch } from "@/lib/api";

type Mode = "register" | "login";
type RegisterStep = "identity" | "pin";

export default function AuthPage() {
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [mode, setMode] = useState<Mode>("register");
  const [step, setStep] = useState<RegisterStep>("identity");

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showPin, setShowPin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.ok && data?.user) {
          router.replace("/leagues");
          return;
        }
        setCheckingAuth(false);
      })
      .catch(() => {
        if (active) setCheckingAuth(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  function switchMode(next: Mode) {
    setMode(next);
    setStep("identity");
    setPin("");
    setConfirmPin("");
    setError(null);
  }

  function sanitizeUsernameInput(val: string) {
    return val.toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 24);
  }

  function sanitizePinInput(val: string) {
    return val.replace(/\D/g, "").slice(0, 6);
  }

  async function handleIdentityContinue(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedUser = username.trim().toLowerCase();

    if (!trimmedName) {
      setError("Enter a display name.");
      return;
    }
    if (trimmedUser.length < 3) {
      setError("Username must be at least 3 characters.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        available?: boolean;
        exists?: boolean;
        message?: string;
      }>("/api/auth/check-username", {
        method: "POST",
        body: JSON.stringify({ username: trimmedUser }),
      });
      if (!res.ok) {
        setError(res.message ?? "Could not verify username.");
        return;
      }
      if (!res.available) {
        setError("That username is already taken. Choose another or switch to Sign In.");
        return;
      }
      setStep("pin");
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (pin.length < 4 || pin.length > 6) {
      setError("PIN code must be 4 to 6 digits.");
      return;
    }
    if (pin !== confirmPin) {
      setError("PIN codes do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim().toLowerCase(),
          pin,
          confirmPin,
        }),
      });
      if (!res.ok) {
        setError(res.message ?? "Could not create account.");
        return;
      }
      router.replace("/leagues");
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim().toLowerCase();
    if (trimmedUser.length < 3) {
      setError("Enter your username.");
      return;
    }
    if (pin.length < 4 || pin.length > 6) {
      setError("Enter your 4 to 6 digit PIN code.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: trimmedUser, pin }),
      });
      if (!res.ok) {
        setError(res.message ?? "Invalid username or PIN code.");
        return;
      }
      router.replace("/leagues");
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  if (checkingAuth) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-text-muted transition hover:text-text-main"
        >
          <ArrowLeft className="h-4 w-4" /> Back home
        </Link>

        <div className="card space-y-6 p-6 md:p-8 shadow-2xl shadow-black/40">
          {/* Header */}
          <div className="space-y-1.5">
            <span className="badge border border-secondary/30 bg-secondary/15 text-secondary uppercase">
              <ShieldCheck className="h-3.5 w-3.5" />
              {mode === "register" ? "New Player" : "Welcome Back"}
            </span>
            <h1 className="font-display text-4xl font-bold tracking-tight text-white">
              {mode === "register"
                ? step === "identity"
                  ? "Create Your Profile"
                  : "Set Your PIN Code"
                : "Sign In With PIN"}
            </h1>
            <p className="text-sm text-text-muted">
              {mode === "register"
                ? step === "identity"
                  ? "Pick a display name and a unique username for your league."
                  : `Protecting @${username} with a quick 4–6 digit PIN.`
                : "Enter your username and PIN code to jump back in."}
            </p>
          </div>

          {/* Mode tabs */}
          <div className="grid grid-cols-2 rounded-pill border border-white/10 bg-surface-low p-1">
            <button
              type="button"
              onClick={() => switchMode("register")}
              className={`rounded-pill py-2 text-xs font-bold uppercase tracking-wider transition ${
                mode === "register"
                  ? "bg-primary text-white shadow"
                  : "text-text-muted hover:text-white"
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => switchMode("login")}
              className={`rounded-pill py-2 text-xs font-bold uppercase tracking-wider transition ${
                mode === "login"
                  ? "bg-primary text-white shadow"
                  : "text-text-muted hover:text-white"
              }`}
            >
              Sign In
            </button>
          </div>

          {/* CREATE ACCOUNT: Step 1 — Display Name + Unique Username */}
          {mode === "register" && step === "identity" && (
            <form onSubmit={handleIdentityContinue} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Display name
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" />
                  <input
                    className="input-field pl-10"
                    placeholder="e.g. Virat Fan"
                    required
                    maxLength={40}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Unique username
                </label>
                <div className="relative">
                  <AtSign className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" />
                  <input
                    className="input-field pl-10 font-mono"
                    placeholder="e.g. virat_18"
                    required
                    minLength={3}
                    maxLength={24}
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={username}
                    onChange={(e) => setUsername(sanitizeUsernameInput(e.target.value))}
                  />
                </div>
                <p className="text-[11px] text-text-dim">
                  Lowercase letters, numbers, dots, hyphens, or underscores (3–24 chars).
                </p>
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full">
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Checking...
                  </>
                ) : (
                  <>
                    Continue <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* CREATE ACCOUNT: Step 2 — PIN + Confirm PIN */}
          {mode === "register" && step === "pin" && (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-white/10 bg-surface-low px-3.5 py-2.5 text-sm">
                <div>
                  <div className="font-semibold text-white">{name}</div>
                  <div className="font-mono text-xs text-secondary">@{username}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep("identity");
                    setPin("");
                    setConfirmPin("");
                    setError(null);
                  }}
                  className="text-xs font-semibold text-text-muted underline hover:text-white"
                >
                  Edit
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  PIN code (4–6 digits)
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" />
                  <input
                    type={showPin ? "text" : "password"}
                    inputMode="numeric"
                    pattern="\d{4,6}"
                    required
                    autoFocus
                    className="input-field pl-10 pr-10 font-mono tracking-[0.35em]"
                    placeholder="••••"
                    value={pin}
                    onChange={(e) => setPin(sanitizePinInput(e.target.value))}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? "Hide PIN" : "Show PIN"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-dim hover:text-white"
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Confirm PIN code
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" />
                  <input
                    type={showPin ? "text" : "password"}
                    inputMode="numeric"
                    pattern="\d{4,6}"
                    required
                    className="input-field pl-10 font-mono tracking-[0.35em]"
                    placeholder="••••"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(sanitizePinInput(e.target.value))}
                  />
                </div>
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full">
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    Save PIN & Enter Hub <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* SIGN IN: Username + PIN */}
          {mode === "login" && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Username
                </label>
                <div className="relative">
                  <AtSign className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" />
                  <input
                    className="input-field pl-10 font-mono"
                    placeholder="your_username"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={username}
                    onChange={(e) => setUsername(sanitizeUsernameInput(e.target.value))}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  PIN code
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" />
                  <input
                    type={showPin ? "text" : "password"}
                    inputMode="numeric"
                    pattern="\d{4,6}"
                    required
                    className="input-field pl-10 pr-10 font-mono tracking-[0.35em]"
                    placeholder="••••"
                    value={pin}
                    onChange={(e) => setPin(sanitizePinInput(e.target.value))}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? "Hide PIN" : "Show PIN"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-dim hover:text-white"
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full">
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Signing in...
                  </>
                ) : (
                  <>
                    Sign In <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {error && (
            <div className="rounded-md border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
