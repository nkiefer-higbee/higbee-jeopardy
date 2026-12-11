import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/src/db";
import {
  activeQuestionState,
  categories,
  finalRounds,
  finalRoundSubmissions,
  gameParticipants,
  games,
  questions,
  rounds,
  scoreEvents,
  users,
} from "@/src/db/schema";
import {
  areAllConnectedPlayersInHighPoll,
  computeLeaderboard,
  CONNECTED_WINDOW_MS,
} from "./game-rules";

export async function maybePromotePreparedQuestion(gameId: string): Promise<boolean> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const [game] = await tx.select().from(games).where(eq(games.id, gameId)).limit(1);
    if (!game || game.status !== "in_progress") return false;

    const [aqs] = await tx
      .select()
      .from(activeQuestionState)
      .where(eq(activeQuestionState.gameId, gameId))
      .limit(1);

    if (!aqs || aqs.phase !== "preparing_question") return false;

    const deadlinePassed = aqs.prepareDeadlineAt !== null && now >= aqs.prepareDeadlineAt;
    let ready = deadlinePassed;

    if (!ready) {
      const participants = await tx
        .select({
          status: gameParticipants.status,
          lastSeenAt: gameParticipants.lastSeenAt,
          pollMode: gameParticipants.pollMode,
          highPollAckVersion: gameParticipants.highPollAckVersion,
        })
        .from(gameParticipants)
        .where(eq(gameParticipants.gameId, gameId));

      ready = areAllConnectedPlayersInHighPoll(participants, game.stateVersion, now);
    }

    if (!ready) return false;

    const buzzOpensAt = new Date(now.getTime() + game.buzzDelaySeconds * 1000);
    const nextPhase = game.buzzDelaySeconds > 0 ? "revealed_delay" : "buzz_open";

    const updated = await tx
      .update(activeQuestionState)
      .set({
        phase: nextPhase,
        prepareDeadlineAt: null,
        buzzOpensAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(activeQuestionState.gameId, gameId),
          eq(activeQuestionState.phase, "preparing_question"),
        ),
      )
      .returning({ gameId: activeQuestionState.gameId });

    if (updated.length === 0) return false;

    await tx
      .update(games)
      .set({
        stateVersion: sql`${games.stateVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(games.id, gameId));

    return true;
  });
}

export async function attemptBuzzIn(gameId: string, userId: string) {
  const now = new Date();

  return db.transaction(async (tx) => {
    const [game] = await tx.select().from(games).where(eq(games.id, gameId)).limit(1);
    if (!game || game.status !== "in_progress") {
      return { won: false, reason: "Game is not in progress." };
    }

    const [participant] = await tx
      .select()
      .from(gameParticipants)
      .where(and(eq(gameParticipants.gameId, gameId), eq(gameParticipants.userId, userId)))
      .limit(1);

    if (!participant || participant.status !== "joined") {
      return { won: false, reason: "You are not a joined player in this game." };
    }

    const [currentAqs] = await tx
      .select()
      .from(activeQuestionState)
      .where(eq(activeQuestionState.gameId, gameId))
      .limit(1);

    if (!currentAqs || !currentAqs.questionId) {
      return { won: false, reason: "No active question." };
    }

    if (currentAqs.lockedOutUserIds.includes(userId)) {
      return { won: false, reason: "You already attempted this question." };
    }

    const answerExpiresAt = new Date(now.getTime() + game.answerTimeSeconds * 1000);

    const claimed = await tx
      .update(activeQuestionState)
      .set({
        phase: "player_answering",
        activeBuzzerUserId: userId,
        buzzedAt: now,
        answerExpiresAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(activeQuestionState.gameId, gameId),
          inArray(activeQuestionState.phase, ["revealed_delay", "buzz_open"]),
          lte(activeQuestionState.buzzOpensAt, now),
          isNull(activeQuestionState.activeBuzzerUserId),
        ),
      )
      .returning();

    if (claimed.length === 0) {
      return {
        won: false,
        reason: currentAqs.activeBuzzerUserId
          ? "Another player rang in first."
          : "The bell is not open yet.",
      };
    }

    await tx
      .update(games)
      .set({
        stateVersion: sql`${games.stateVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(games.id, gameId));

    return {
      won: true,
      buzzedAt: now.toISOString(),
      answerExpiresAt: answerExpiresAt.toISOString(),
    };
  });
}

export async function buildGameSnapshot(
  gameId: string,
  viewerUserId: string,
  isGameMaster: boolean,
) {
  const now = new Date();
  const [game] = await db.select().from(games).where(eq(games.id, gameId)).limit(1);
  if (!game) return null;

  const [aqsRows, participantRows, roundRows, eventRows, finalRoundRows, finalSubRows] =
    await Promise.all([
      db
        .select()
        .from(activeQuestionState)
        .where(eq(activeQuestionState.gameId, gameId))
        .limit(1),
      db
        .select({
          id: gameParticipants.id,
          userId: gameParticipants.userId,
          status: gameParticipants.status,
          lastSeenAt: gameParticipants.lastSeenAt,
          pollMode: gameParticipants.pollMode,
          highPollAckVersion: gameParticipants.highPollAckVersion,
          name: users.name,
          email: users.email,
        })
        .from(gameParticipants)
        .innerJoin(users, eq(gameParticipants.userId, users.id))
        .where(eq(gameParticipants.gameId, gameId)),
      db.select().from(rounds).where(eq(rounds.gameId, gameId)).orderBy(asc(rounds.roundNumber)),
      db
        .select()
        .from(scoreEvents)
        .where(eq(scoreEvents.gameId, gameId))
        .orderBy(desc(scoreEvents.createdAt)),
      db.select().from(finalRounds).where(eq(finalRounds.gameId, gameId)).limit(1),
      db.select().from(finalRoundSubmissions).where(eq(finalRoundSubmissions.gameId, gameId)),
    ]);

  const aqs = aqsRows[0] ?? null;
  const activeRound =
    roundRows.find((r) => r.id === game.activeRoundId) ?? roundRows[0] ?? null;

  let boardCategories: Array<{
    id: string;
    name: string;
    sortOrder: number;
    questions: Array<{
      id: string;
      pointValue: number;
      status: string;
      resolvedDoublePoints: boolean | null;
      prompt?: string;
      answer?: string;
    }>;
  }> = [];

  let activeQuestionDetail: {
    id: string;
    categoryName: string;
    pointValue: number;
    prompt: string;
    answer?: string;
    isDoublePoints: boolean;
  } | null = null;

  if (activeRound) {
    const catRows = await db
      .select()
      .from(categories)
      .where(eq(categories.roundId, activeRound.id))
      .orderBy(asc(categories.sortOrder));

    const catIds = catRows.map((c) => c.id);
    const qRows =
      catIds.length > 0
        ? await db
            .select()
            .from(questions)
            .where(inArray(questions.categoryId, catIds))
            .orderBy(asc(questions.sortOrder), asc(questions.pointValue))
        : [];

    boardCategories = catRows.map((cat) => ({
      id: cat.id,
      name: cat.name,
      sortOrder: cat.sortOrder,
      questions: qRows
        .filter((q) => q.categoryId === cat.id && q.status !== "skipped")
        .map((q) => ({
          id: q.id,
          pointValue: q.pointValue,
          status: q.status,
          resolvedDoublePoints:
            isGameMaster || q.status === "answered" || q.status === "active"
              ? q.resolvedDoublePoints
              : null,
          ...(isGameMaster ? { prompt: q.prompt, answer: q.answer } : {}),
        })),
    }));

    if (aqs?.questionId) {
      const q = qRows.find((item) => item.id === aqs.questionId);
      const cat = q ? catRows.find((c) => c.id === q.categoryId) : undefined;
      const canSeeQuestion =
        isGameMaster || (aqs.phase !== "board" && aqs.phase !== "preparing_question");

      if (q && cat && canSeeQuestion) {
        activeQuestionDetail = {
          id: q.id,
          categoryName: cat.name,
          pointValue: q.pointValue,
          prompt: q.prompt,
          isDoublePoints: q.resolvedDoublePoints,
          ...(isGameMaster ? { answer: q.answer } : {}),
        };
      }
    }
  }

  const leaderboard = computeLeaderboard(
    participantRows.map((p) => ({ userId: p.userId, name: p.name, email: p.email })),
    eventRows,
  );

  const participantMap = new Map(participantRows.map((p) => [p.userId, p]));
  const activeBuzzer = aqs?.activeBuzzerUserId
    ? participantMap.get(aqs.activeBuzzerUserId) ?? null
    : null;

  const effectivePhase =
    aqs &&
    aqs.phase === "revealed_delay" &&
    aqs.buzzOpensAt !== null &&
    now >= aqs.buzzOpensAt
      ? "buzz_open"
      : aqs?.phase ?? "board";

  const connectedPlayers = participantRows.filter(
    (p) =>
      p.status === "joined" &&
      p.lastSeenAt !== null &&
      now.getTime() - p.lastSeenAt.getTime() <= CONNECTED_WINDOW_MS,
  );
  const highPollReadyCount = connectedPlayers.filter(
    (p) => p.pollMode === "high" && p.highPollAckVersion >= game.stateVersion,
  ).length;

  const fr = finalRoundRows[0] ?? null;
  const finalRoundPayload = fr
    ? {
        categoryName: fr.categoryName,
        phase: fr.phase,
        prompt:
          isGameMaster ||
          fr.phase === "answering" ||
          fr.phase === "grading" ||
          fr.phase === "completed"
            ? fr.prompt
            : null,
        answer: isGameMaster || fr.phase === "completed" ? fr.answer : null,
        answerExpiresAt: fr.answerExpiresAt?.toISOString() ?? null,
        submissions: finalSubRows
          .filter(
            (sub) =>
              isGameMaster || fr.phase === "completed" || sub.userId === viewerUserId,
          )
          .map((sub) => {
            const p = participantMap.get(sub.userId);
            return {
              userId: sub.userId,
              name: p?.name ?? "Player",
              wager: sub.wager,
              wagerLocked: Boolean(sub.wagerLockedAt),
              answerText: sub.answerText,
              submitted: Boolean(sub.submittedAt),
              isCorrect: sub.isCorrect,
            };
          }),
        wagerCount: finalSubRows.filter((s) => Boolean(s.wagerLockedAt)).length,
        answerCount: finalSubRows.filter((s) => Boolean(s.submittedAt)).length,
      }
    : null;

  return {
    unchanged: false,
    serverNow: now.toISOString(),
    viewerRole: isGameMaster ? "game_master" : "player",
    viewerUserId,
    game: {
      id: game.id,
      title: game.title,
      joinCode: game.joinCode,
      status: game.status,
      activeRoundId: activeRound?.id ?? null,
      buzzDelaySeconds: game.buzzDelaySeconds,
      answerTimeSeconds: game.answerTimeSeconds,
      finalAnswerTimeSeconds: game.finalAnswerTimeSeconds,
      wrongAnswerPenalty: game.wrongAnswerPenalty,
      finalRoundEnabled: game.finalRoundEnabled,
      stateVersion: game.stateVersion,
    },
    rounds: roundRows.map((r) => ({
      id: r.id,
      roundNumber: r.roundNumber,
      title: r.title,
      status: r.status,
    })),
    board: boardCategories,
    activeQuestionState: aqs
      ? {
          phase: effectivePhase,
          rawPhase: aqs.phase,
          prepareDeadlineAt: aqs.prepareDeadlineAt?.toISOString() ?? null,
          buzzOpensAt: aqs.buzzOpensAt?.toISOString() ?? null,
          answerExpiresAt: aqs.answerExpiresAt?.toISOString() ?? null,
          activeBuzzer: activeBuzzer
            ? { userId: activeBuzzer.userId, name: activeBuzzer.name }
            : null,
          lockedOutUserIds: aqs.lockedOutUserIds,
          question: activeQuestionDetail,
          syncStatus: {
            connectedCount: connectedPlayers.length,
            highPollReadyCount,
          },
        }
      : null,
    participants: participantRows.map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      status: p.status,
      pollMode: p.pollMode,
      connected:
        p.lastSeenAt !== null &&
        now.getTime() - p.lastSeenAt.getTime() <= CONNECTED_WINDOW_MS,
    })),
    leaderboard,
    scoreHistory: isGameMaster
      ? eventRows.slice(0, 40).map((ev) => ({
          id: ev.id,
          userId: ev.userId,
          playerName: participantMap.get(ev.userId)?.name ?? "Player",
          questionId: ev.questionId,
          delta: ev.delta,
          reason: ev.reason,
          note: ev.note,
          reverted: Boolean(ev.revertedByEventId),
          createdAt: ev.createdAt.toISOString(),
        }))
      : [],
    finalRound: finalRoundPayload,
  };
}
