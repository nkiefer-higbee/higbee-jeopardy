import { Suspense } from "react";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/src/db";
import { gameParticipants, games } from "@/src/db/schema";
import { requireUser } from "@/src/lib/dal";
import { AppHeader } from "@/src/components/AppHeader";
import { DashboardClient, type DashboardGame } from "@/src/components/DashboardClient";

async function DashboardContent() {
  const user = await requireUser();

  const [ownedRaw, memberships] = await Promise.all([
    db.select().from(games).where(eq(games.gameMasterId, user.id)).orderBy(desc(games.createdAt)),
    db
      .select({ gameId: gameParticipants.gameId })
      .from(gameParticipants)
      .where(eq(gameParticipants.userId, user.id)),
  ]);

  const memberGameIds = memberships
    .map((m) => m.gameId)
    .filter((id) => !ownedRaw.some((g) => g.id === id));

  const joinedRaw =
    memberGameIds.length > 0
      ? await db
          .select()
          .from(games)
          .where(inArray(games.id, memberGameIds))
          .orderBy(desc(games.createdAt))
      : [];

  const serialize = (g: (typeof ownedRaw)[number]): DashboardGame => ({
    id: g.id,
    title: g.title,
    joinCode: g.joinCode,
    status: g.status,
    buzzDelaySeconds: g.buzzDelaySeconds,
    answerTimeSeconds: g.answerTimeSeconds,
    finalRoundEnabled: g.finalRoundEnabled,
    createdAt: g.createdAt.toISOString(),
  });

  return (
    <>
      <AppHeader user={user} />
      <DashboardClient
        userRole={user.role}
        ownedGames={ownedRaw.map(serialize)}
        joinedGames={joinedRaw.map(serialize)}
      />
    </>
  );
}

export default function DashboardPage() {
  return (
    <div className="min-h-screen bg-slate-950">
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
            Loading dashboard...
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </div>
  );
}
