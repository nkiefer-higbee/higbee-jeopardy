import { Suspense } from "react";
import { redirect } from "next/navigation";
import { checkGameAccess, requireUser } from "@/src/lib/dal";
import { buildGameSnapshot } from "@/src/lib/game-engine";
import { AppHeader } from "@/src/components/AppHeader";
import { LiveGameClient } from "@/src/components/game/LiveGameClient";
import type { LiveGameSnapshot } from "@/src/components/game/types";

interface PlayGamePageProps {
  params: Promise<{ gameId: string }>;
}

async function PlayGameContent({ params }: PlayGamePageProps) {
  const { gameId } = await params;
  const user = await requireUser(`/login?next=/games/${gameId}/play`);
  const access = await checkGameAccess(gameId, user.id);

  if (!access.game) {
    redirect("/dashboard");
  }

  if (!access.isGameMaster && !access.participant) {
    redirect(`/games/${gameId}/join`);
  }

  const snapshot = await buildGameSnapshot(gameId, user.id, access.isGameMaster);
  if (!snapshot) {
    redirect("/dashboard");
  }

  return (
    <>
      <AppHeader user={user} />
      <LiveGameClient initialSnapshot={snapshot as LiveGameSnapshot} />
    </>
  );
}

export default function PlayGamePage(props: PlayGamePageProps) {
  return (
    <div className="min-h-screen bg-slate-950">
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
            Entering game room...
          </div>
        }
      >
        <PlayGameContent params={props.params} />
      </Suspense>
    </div>
  );
}
