"use client";

import { useState } from "react";
import Link from "next/link";
import { Mail, ArrowLeft, ExternalLink } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function AuthPage() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [devUrl, setDevUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    setDevUrl(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; devVerifyUrl?: string }>("/api/auth/magic", {
        method: "POST",
        body: JSON.stringify({ email, name: name || undefined }),
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setMessage(res.message);
        if (res.devVerifyUrl) setDevUrl(res.devVerifyUrl);
      }
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-main">
          <ArrowLeft className="h-4 w-4" /> Back home
        </Link>

        <div className="card p-6 md:p-8 space-y-6">
          <div className="space-y-1.5">
            <span className="badge bg-secondary/15 text-secondary border border-secondary/30">SIGN IN</span>
            <h1 className="font-display text-4xl font-bold tracking-tight">Join Your League</h1>
            <p className="text-sm text-text-muted">Sign in with an email magic link or Google account.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-text-muted uppercase tracking-wider">Display name (optional)</label>
              <input
                className="input-field"
                placeholder="e.g. Virat Fan"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-text-muted uppercase tracking-wider">Email address</label>
              <input
                className="input-field"
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full">
              <Mail className="h-4 w-4" />
              {loading ? "Sending link..." : "Send magic link"}
            </button>
          </form>

          {error && (
            <div className="rounded-md border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          {message && (
            <div className="rounded-md border border-success/40 bg-success-container/40 px-3.5 py-3 text-sm text-green-200 space-y-2">
              <p>{message}</p>
              {devUrl && (
                <a
                  href={devUrl}
                  className="inline-flex items-center gap-1.5 font-semibold text-secondary underline"
                >
                  Click here to sign in now (dev mode) <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-outline-subtle" />
            <span className="mx-3 text-xs text-text-dim uppercase">or</span>
            <div className="flex-grow border-t border-outline-subtle" />
          </div>

          <a href="/api/auth/google" className="btn-secondary w-full">
            Continue with Google
          </a>
        </div>
      </div>
    </main>
  );
}
