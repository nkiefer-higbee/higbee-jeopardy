import { NextResponse } from "next/server";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import { categories, finalRounds, games, questions, rounds } from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";

const updateGameSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  buzzDelaySeconds: z.number().int().min(0).max(30).optional(),
  answerTimeSeconds: z.number().int().min(3).max(120).optional(),
  finalAnswerTimeSeconds: z.number().int().min(10).max(300).optional(),
  wrongAnswerPenalty: z.boolean().optional(),
  finalRoundEnabled: z.boolean().optional(),
  finalRound: z
    .object({
      categoryName: z.string().trim().min(1).max(120),
      prompt: z.string().trim().max(2000),
      answer: z.string().trim().max(1000),
    })
    .optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || !access.isGameMaster) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [gameRounds, finalRoundRows] = await Promise.all([
    db.select().from(rounds).where(eq(rounds.gameId, gameId)).orderBy(asc(rounds.roundNumber)),
    db.select().from(finalRounds).where(eq(finalRounds.gameId, gameId)).limit(1),
  ]);

  const roundIds = gameRounds.map((r) => r.id);
  const gameCategories =
    roundIds.length > 0
      ? await db
          .select()
          .from(categories)
          .where(inArray(categories.roundId, roundIds))
          .orderBy(asc(categories.sortOrder))
      : [];

  const categoryIds = gameCategories.map((c) => c.id);
  const gameQuestions =
    categoryIds.length > 0
      ? await db
          .select()
          .from(questions)
          .where(inArray(questions.categoryId, categoryIds))
          .orderBy(asc(questions.sortOrder), asc(questions.pointValue))
      : [];

  const nestedRounds = gameRounds.map((round) => ({
    ...round,
    categories: gameCategories
      .filter((c) => c.roundId === round.id)
      .map((cat) => ({
        ...cat,
        questions: gameQuestions.filter((q) => q.categoryId === cat.id),
      })),
  }));

  return NextResponse.json({
    game: access.game,
    rounds: nestedRounds,
    finalRound: finalRoundRows[0] ?? null,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || !access.isGameMaster) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateGameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { finalRound, ...gameUpdates } = parsed.data;
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(games)
      .set({
        ...gameUpdates,
        stateVersion: sql`${games.stateVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(games.id, gameId));

    if (finalRound) {
      await tx
        .insert(finalRounds)
        .values({
          gameId,
          categoryName: finalRound.categoryName,
          prompt: finalRound.prompt,
          answer: finalRound.answer,
          phase: "setup",
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: finalRounds.gameId,
          set: {
            categoryName: finalRound.categoryName,
            prompt: finalRound.prompt,
            answer: finalRound.answer,
            updatedAt: now,
          },
        });
    }
  });

  return NextResponse.json({ updated: true });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || !access.isGameMaster) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await db.delete(games).where(eq(games.id, gameId));
  return NextResponse.json({ deleted: true });
}
