import Link from "next/link";
import { Lock } from "lucide-react";

export default function InviteRequiredPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-slate-950 via-blue-950/60 to-slate-950 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-white">Invitation Required</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-400">
          Higbee Quiz Show is invite-only. Your Microsoft 365 email does not have an active
          invitation yet. Ask a Game Master to invite your email address, then try signing in again.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-300 transition"
        >
          Back to Sign In
        </Link>
      </div>
    </main>
  );
}
