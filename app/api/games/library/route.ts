import { NextResponse } from "next/server";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/src/db";
import { categories, games, questions, rounds } from "@/src/db/schema";
import { getApiUser } from "@/src/lib/dal";

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "game_master") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const ownedGames = await db
    .select({ id: games.id, title: games.title, createdAt: games.createdAt })
    .from(games)
    .where(eq(games.gameMasterId, user.id))
    .orderBy(desc(games.createdAt));

  const gameIds = ownedGames.map((g) => g.id);
  if (gameIds.length === 0) {
    return NextResponse.json({ games: [] });
  }

  const allRounds = await db
    .select()
    .from(rounds)
    .where(inArray(rounds.gameId, gameIds))
    .orderBy(asc(rounds.roundNumber));

  const roundIds = allRounds.map((r) => r.id);
  const allCategories =
    roundIds.length > 0
      ? await db
          .select()
          .from(categories)
          .where(inArray(categories.roundId, roundIds))
          .orderBy(asc(categories.sortOrder))
      : [];

  const categoryIds = allCategories.map((c) => c.id);
  const allQuestions =
    categoryIds.length > 0
      ? await db
          .select()
          .from(questions)
          .where(inArray(questions.categoryId, categoryIds))
          .orderBy(asc(questions.sortOrder), asc(questions.pointValue))
      : [];

  const tree = ownedGames.map((game) => ({
    ...game,
    rounds: allRounds
      .filter((r) => r.gameId === game.id)
      .map((round) => ({
        ...round,
        categories: allCategories
          .filter((c) => c.roundId === round.id)
          .map((cat) => ({
            ...cat,
            questions: allQuestions.filter((q) => q.categoryId === cat.id),
          })),
      })),
  }));

  return NextResponse.json({ games: tree });
}
