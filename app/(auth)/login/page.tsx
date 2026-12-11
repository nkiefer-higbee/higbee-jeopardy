import { Suspense } from "react";
import { Trophy } from "lucide-react";
import { MicrosoftSignInButton } from "@/src/components/MicrosoftSignInButton";

interface LoginPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

async function LoginCard({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = params.next && params.next.startsWith("/") ? params.next : "/dashboard";

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20">
          <Trophy className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">Higbee Quiz Show</h1>
        <p className="mt-2 text-sm text-slate-400">
          Invite-only team trivia powered by Microsoft 365 SSO.
        </p>
      </div>

      {params.error && (
        <div className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          Sign-in could not be completed. Make sure you were invited by a Game Master and are using
          your invited Microsoft 365 account.
        </div>
      )}

      <MicrosoftSignInButton callbackURL={nextPath} />

      <p className="mt-6 text-center text-xs text-slate-500">
        New players need an active invitation from a Game Master before their first Microsoft 365
        sign-in.
      </p>
    </div>
  );
}

export default function LoginPage(props: LoginPageProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-slate-950 via-blue-950/60 to-slate-950 p-4">
      <Suspense
        fallback={
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center text-sm text-slate-400">
            Loading sign-in...
          </div>
        }
      >
        <LoginCard searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
