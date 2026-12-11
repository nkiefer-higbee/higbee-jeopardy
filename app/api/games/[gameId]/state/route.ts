import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/db";
import { activeQuestionState, gameParticipants, games, type PollMode } from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import { buildGameSnapshot, maybePromotePreparedQuestion } from "@/src/lib/game-engine";

export async function GET(
  request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || (!access.isGameMaster && !access.participant)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const sinceVersionParam = searchParams.get("sinceVersion");
  const sinceVersion = sinceVersionParam !== null ? Number(sinceVersionParam) : null;
  const pollModeParam = searchParams.get("pollMode");
  const pollMode: PollMode = pollModeParam === "high" ? "high" : "low";
  const now = new Date();

  if (access.participant) {
    await db
      .update(gameParticipants)
      .set({
        status: "joined",
        joinedAt: access.participant.joinedAt ?? now,
        lastSeenAt: now,
        pollMode,
        ...(pollMode === "high" ? { highPollAckVersion: access.game.stateVersion } : {}),
      })
      .where(and(eq(gameParticipants.gameId, gameId), eq(gameParticipants.userId, user.id)));
  }

  const [aqsRow] = await db
    .select({ phase: activeQuestionState.phase })
    .from(activeQuestionState)
    .where(eq(activeQuestionState.gameId, gameId))
    .limit(1);

  let currentVersion = access.game.stateVersion;
  let currentPhase = aqsRow?.phase ?? "board";

  if (currentPhase === "preparing_question") {
    const promoted = await maybePromotePreparedQuestion(gameId);
    if (promoted) {
      const [freshGame] = await db
        .select({ stateVersion: games.stateVersion })
        .from(games)
        .where(eq(games.id, gameId))
        .limit(1);
      const [freshAqs] = await db
        .select({ phase: activeQuestionState.phase })
        .from(activeQuestionState)
        .where(eq(activeQuestionState.gameId, gameId))
        .limit(1);
      currentVersion = freshGame?.stateVersion ?? currentVersion + 1;
      currentPhase = freshAqs?.phase ?? "revealed_delay";
    }
  }

  if (sinceVersion !== null && Number.isFinite(sinceVersion) && sinceVersion === currentVersion) {
    return NextResponse.json(
      {
        unchanged: true,
        serverNow: now.toISOString(),
        stateVersion: currentVersion,
        gameStatus: access.game.status,
        phase: currentPhase,
      },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const snapshot = await buildGameSnapshot(gameId, user.id, access.isGameMaster);
  if (!snapshot) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }

  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
}
