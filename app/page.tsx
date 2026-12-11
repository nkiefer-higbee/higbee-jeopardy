import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Trophy, Sparkles, Bell, ShieldCheck } from "lucide-react";
import { getOptionalUser } from "@/src/lib/dal";

async function HomeRedirectCheck() {
  const user = await getOptionalUser();
  if (user) {
    redirect("/dashboard");
  }
  return null;
}

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-slate-950 via-blue-950/60 to-slate-950 px-4 py-16">
      <Suspense fallback={null}>
        <HomeRedirectCheck />
      </Suspense>

      <div className="mx-auto max-w-3xl text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-400 text-slate-950 shadow-xl shadow-amber-500/25">
          <Trophy className="h-9 w-9" />
        </div>
        <h1 className="text-4xl font-black tracking-tight text-white sm:text-5xl">
          Higbee Quiz Show
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base text-slate-300">
          Host live, Jeopardy-style team trivia with synchronized buzz-ins, double-point questions,
          live leaderboards, and a final wagering round.
        </p>

        <div className="mt-8 flex items-center justify-center gap-4">
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-xl bg-amber-400 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:bg-amber-300 transition"
          >
            Sign in with Microsoft 365
          </Link>
        </div>

        <div className="mt-14 grid gap-4 text-left sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <Bell className="h-5 w-5 text-amber-400 mb-3" />
            <h2 className="text-sm font-bold text-white">Synchronized Buzzer</h2>
            <p className="mt-1 text-xs text-slate-400">
              Pre-armed high-poll sync ensures every player sees the question together and the first
              bell wins deterministically.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <Sparkles className="h-5 w-5 text-amber-400 mb-3" />
            <h2 className="text-sm font-bold text-white">Double Points & Final Bet</h2>
            <p className="mt-1 text-xs text-slate-400">
              Configure fixed or randomly placed double-point tiles and finish with an optional
              free-answer wagering round.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <ShieldCheck className="h-5 w-5 text-amber-400 mb-3" />
            <h2 className="text-sm font-bold text-white">Invite-Only M365 SSO</h2>
            <p className="mt-1 text-xs text-slate-400">
              Protected by Microsoft 365 authentication and Game Master invitations for your team.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
