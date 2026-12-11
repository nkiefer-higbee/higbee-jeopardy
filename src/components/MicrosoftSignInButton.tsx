"use client";

import { useState } from "react";
import { signIn } from "@/src/lib/auth-client";

interface MicrosoftSignInButtonProps {
  callbackURL?: string;
  label?: string;
}

export function MicrosoftSignInButton({
  callbackURL = "/dashboard",
  label = "Sign in with Microsoft 365",
}: MicrosoftSignInButtonProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignIn() {
    setLoading(true);
    setError(null);
    try {
      await signIn.social({
        provider: "microsoft",
        callbackURL,
        errorCallbackURL: "/invite-required",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start Microsoft sign-in.");
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleSignIn}
        disabled={loading}
        className="w-full inline-flex items-center justify-center gap-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 px-5 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/20 transition cursor-pointer"
      >
        <svg className="h-5 w-5" viewBox="0 0 21 21" aria-hidden="true">
          <rect x="1" y="1" width="9" height="9" fill="#f25022" />
          <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
          <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
          <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
        </svg>
        <span>{loading ? "Redirecting to Microsoft..." : label}</span>
      </button>
      {error && <p className="text-xs text-rose-400 text-center">{error}</p>}
    </div>
  );
}
