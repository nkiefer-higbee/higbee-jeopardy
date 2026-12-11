import { Suspense } from "react";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { CheckCircle2, Mail, ShieldAlert } from "lucide-react";
import { db } from "@/src/db";
import { appInvitations } from "@/src/db/schema";
import { MicrosoftSignInButton } from "@/src/components/MicrosoftSignInButton";

interface InvitePageProps {
  params: Promise<{ token: string }>;
}

async function InviteDetails({ params }: InvitePageProps) {
  const { token } = await params;

  const rows = await db
    .select()
    .from(appInvitations)
    .where(eq(appInvitations.token, token))
    .limit(1);

  const invite = rows[0];
  const now = new Date();
  const isExpired = !invite || invite.expiresAt <= now;
  const isAccepted = Boolean(invite?.acceptedAt);

  if (!invite || isExpired) {
    return (
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-white">Invitation Not Found or Expired</h1>
        <p className="mt-2 text-sm text-slate-400">
          This invitation link is no longer valid. Ask your Game Master for a fresh invitation link.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 transition"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  const callbackURL = invite.gameId ? `/games/${invite.gameId}/join` : "/dashboard";

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
          {isAccepted ? <CheckCircle2 className="h-6 w-6" /> : <Mail className="h-6 w-6" />}
        </div>
        <h1 className="text-xl font-bold text-white">You&apos;re Invited to Higbee Quiz Show</h1>
        <p className="mt-2 text-sm text-slate-400">
          Sign in with your Microsoft 365 account{" "}
          <span className="font-semibold text-amber-300">{invite.email}</span> to continue as{" "}
          <span className="font-semibold text-white">
            {invite.role === "game_master" ? "Game Master" : "Player"}
          </span>
          .
        </p>
      </div>

      <MicrosoftSignInButton
        callbackURL={callbackURL}
        label="Accept & Sign in with Microsoft 365"
      />
    </div>
  );
}

export default function InviteTokenPage(props: InvitePageProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-slate-950 via-blue-950/60 to-slate-950 p-4">
      <Suspense
        fallback={
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center text-sm text-slate-400">
            Checking invitation...
          </div>
        }
      >
        <InviteDetails params={props.params} />
      </Suspense>
    </main>
  );
}
