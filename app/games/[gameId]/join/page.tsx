import { Suspense } from "react";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/src/db";
import { gameParticipants, games } from "@/src/db/schema";
import { requireUser } from "@/src/lib/dal";
import { newId } from "@/src/lib/ids";

interface JoinPageProps {
  params: Promise<{ gameId: string }>;
}

async function JoinGameHandler({ params }: JoinPageProps) {
  const { gameId } = await params;
  const user = await requireUser(`/login?next=/games/${gameId}/join`);

  const [game] = await db.select().from(games).where(eq(games.id, gameId)).limit(1);
  if (!game) {
    redirect("/dashboard");
  }

  if (game.gameMasterId !== user.id) {
    const now = new Date();
    await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(gameParticipants)
        .where(and(eq(gameParticipants.gameId, gameId), eq(gameParticipants.userId, user.id)))
        .limit(1);

      if (existing[0]) {
        await tx
          .update(gameParticipants)
          .set({
            status: "joined",
            joinedAt: existing[0].joinedAt ?? now,
            lastSeenAt: now,
          })
          .where(eq(gameParticipants.id, existing[0].id));
      } else {
        await tx.insert(gameParticipants).values({
          id: newId(),
          gameId,
          userId: user.id,
          status: "joined",
          joinedAt: now,
          lastSeenAt: now,
        });
      }

      await tx
        .update(games)
        .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
        .where(eq(games.id, gameId));
    });
  }

  redirect(`/games/${gameId}/play`);
  return null;
}

export default function JoinGamePage(props: JoinPageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
          Joining game...
        </div>
      }
    >
      <JoinGameHandler params={props.params} />
    </Suspense>
  );
}
