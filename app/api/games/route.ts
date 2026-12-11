import { NextResponse } from "next/server";
import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import {
  activeQuestionState,
  finalRounds,
  gameParticipants,
  games,
  rounds,
} from "@/src/db/schema";
import { getApiUser } from "@/src/lib/dal";
import { generateJoinCode, newId } from "@/src/lib/ids";

const createGameSchema = z.object({
  title: z.string().trim().min(1).max(120),
  buzzDelaySeconds: z.number().int().min(0).max(30).default(3),
  answerTimeSeconds: z.number().int().min(3).max(120).default(15),
  finalAnswerTimeSeconds: z.number().int().min(10).max(300).default(60),
  wrongAnswerPenalty: z.boolean().default(true),
  finalRoundEnabled: z.boolean().default(true),
});

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [ownedGames, memberships] = await Promise.all([
    db.select().from(games).where(eq(games.gameMasterId, user.id)).orderBy(desc(games.createdAt)),
    db
      .select({ gameId: gameParticipants.gameId, status: gameParticipants.status })
      .from(gameParticipants)
      .where(eq(gameParticipants.userId, user.id)),
  ]);

  const memberGameIds = memberships
    .map((m) => m.gameId)
    .filter((id) => !ownedGames.some((g) => g.id === id));

  const joinedGames =
    memberGameIds.length > 0
      ? await db
          .select()
          .from(games)
          .where(inArray(games.id, memberGameIds))
          .orderBy(desc(games.createdAt))
      : [];

  return NextResponse.json({
    ownedGames,
    joinedGames,
  });
}

export async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "game_master") {
    return NextResponse.json({ error: "Only Game Masters can create games" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createGameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid game configuration", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const gameId = newId();
  const roundId = newId();
  const joinCode = generateJoinCode();

  const created = await db.transaction(async (tx) => {
    const [game] = await tx
      .insert(games)
      .values({
        id: gameId,
        title: parsed.data.title,
        joinCode,
        gameMasterId: user.id,
        status: "draft",
        activeRoundId: roundId,
        buzzDelaySeconds: parsed.data.buzzDelaySeconds,
        answerTimeSeconds: parsed.data.answerTimeSeconds,
        finalAnswerTimeSeconds: parsed.data.finalAnswerTimeSeconds,
        wrongAnswerPenalty: parsed.data.wrongAnswerPenalty,
        finalRoundEnabled: parsed.data.finalRoundEnabled,
      })
      .returning();

    await tx.insert(rounds).values({
      id: roundId,
      gameId,
      roundNumber: 1,
      title: "Round 1",
      status: "setup",
    });

    await tx.insert(activeQuestionState).values({
      gameId,
      phase: "board",
      lockedOutUserIds: [],
    });

    await tx.insert(finalRounds).values({
      gameId,
      categoryName: "Final Round",
      prompt: "",
      answer: "",
      phase: "setup",
    });

    return game;
  });

  return NextResponse.json({ game: created }, { status: 201 });
}
