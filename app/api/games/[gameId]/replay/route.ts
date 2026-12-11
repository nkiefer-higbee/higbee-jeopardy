import { NextResponse } from "next/server";
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import {
  activeQuestionState,
  categories,
  finalRounds,
  games,
  questions,
  rounds,
} from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import { generateJoinCode, newId } from "@/src/lib/ids";

const replaySchema = z.object({
  roundId: z.string().min(1).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }
  if (!access.isGameMaster) {
    return NextResponse.json({ error: "Only the Game Master can replay a round" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = replaySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid replay request" }, { status: 400 });
  }

  const sourceGame = access.game;

  const sourceRounds = await db
    .select()
    .from(rounds)
    .where(eq(rounds.gameId, gameId))
    .orderBy(asc(rounds.roundNumber));

  const targetRounds = parsed.data.roundId
    ? sourceRounds.filter((r) => r.id === parsed.data.roundId)
    : sourceRounds;

  if (targetRounds.length === 0) {
    return NextResponse.json({ error: "Round not found" }, { status: 404 });
  }

  const targetRoundIds = targetRounds.map((r) => r.id);
  const sourceCategories = await db
    .select()
    .from(categories)
    .where(inArray(categories.roundId, targetRoundIds))
    .orderBy(asc(categories.sortOrder));

  const sourceCategoryIds = sourceCategories.map((c) => c.id);
  const sourceQuestions =
    sourceCategoryIds.length > 0
      ? await db
          .select()
          .from(questions)
          .where(inArray(questions.categoryId, sourceCategoryIds))
          .orderBy(asc(questions.sortOrder), asc(questions.pointValue))
      : [];

  const [sourceFinalRound] = await db
    .select()
    .from(finalRounds)
    .where(eq(finalRounds.gameId, gameId))
    .limit(1);

  const newGameId = newId();
  const newJoinCode = generateJoinCode();
  const baseTitle = sourceGame.title.replace(/\s*\(Replay\)$/i, "");
  const replayTitle =
    parsed.data.roundId && sourceRounds.length > 1
      ? `${baseTitle} — ${targetRounds[0].title} (Replay)`
      : `${baseTitle} (Replay)`;

  const newRoundIdMap = new Map<string, string>();
  for (const r of targetRounds) {
    newRoundIdMap.set(r.id, newId());
  }
  const firstNewRoundId = newRoundIdMap.get(targetRounds[0].id)!;

  const createdGame = await db.transaction(async (tx) => {
    const [newGame] = await tx
      .insert(games)
      .values({
        id: newGameId,
        title: replayTitle,
        joinCode: newJoinCode,
        gameMasterId: user.id,
        status: "lobby",
        activeRoundId: firstNewRoundId,
        buzzDelaySeconds: sourceGame.buzzDelaySeconds,
        answerTimeSeconds: sourceGame.answerTimeSeconds,
        finalAnswerTimeSeconds: sourceGame.finalAnswerTimeSeconds,
        wrongAnswerPenalty: sourceGame.wrongAnswerPenalty,
        finalRoundEnabled: sourceGame.finalRoundEnabled,
        stateVersion: 1,
      })
      .returning();

    await tx.insert(rounds).values(
      targetRounds.map((r, idx) => ({
        id: newRoundIdMap.get(r.id)!,
        gameId: newGameId,
        roundNumber: idx + 1,
        title: r.title,
        status: "setup" as const,
      })),
    );

    const newCatIdMap = new Map<string, string>();
    if (sourceCategories.length > 0) {
      for (const c of sourceCategories) {
        newCatIdMap.set(c.id, newId());
      }
      await tx.insert(categories).values(
        sourceCategories.map((c) => ({
          id: newCatIdMap.get(c.id)!,
          roundId: newRoundIdMap.get(c.roundId)!,
          name: c.name,
          sortOrder: c.sortOrder,
          randomDoubleCount: c.randomDoubleCount,
        })),
      );
    }

    if (sourceQuestions.length > 0) {
      await tx.insert(questions).values(
        sourceQuestions.map((q) => ({
          id: newId(),
          categoryId: newCatIdMap.get(q.categoryId)!,
          prompt: q.prompt,
          answer: q.answer,
          pointValue: q.pointValue,
          sortOrder: q.sortOrder,
          isDoublePoints: q.isDoublePoints,
          doublePlacement: q.doublePlacement,
          resolvedDoublePoints: q.isDoublePoints,
          status: "available" as const,
          answeredByUserId: null,
        })),
      );
    }

    await tx.insert(activeQuestionState).values({
      gameId: newGameId,
      phase: "board",
      lockedOutUserIds: [],
    });

    await tx.insert(finalRounds).values({
      gameId: newGameId,
      categoryName: sourceFinalRound?.categoryName ?? "Final Round",
      prompt: sourceFinalRound?.prompt ?? "",
      answer: sourceFinalRound?.answer ?? "",
      phase: "setup",
    });

    return newGame;
  });

  return NextResponse.json({ game: createdGame }, { status: 201 });
}
