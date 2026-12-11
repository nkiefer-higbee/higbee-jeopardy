import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import { gameParticipants, games } from "@/src/db/schema";
import { getApiUser } from "@/src/lib/dal";
import { newId } from "@/src/lib/ids";

const joinCodeSchema = z.object({
  joinCode: z.string().trim().min(4).max(16),
});

export async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = joinCodeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid game code" }, { status: 400 });
  }

  const code = parsed.data.joinCode.toUpperCase();
  const [game] = await db.select().from(games).where(eq(games.joinCode, code)).limit(1);
  if (!game) {
    return NextResponse.json({ error: "Game not found for that code" }, { status: 404 });
  }

  if (game.gameMasterId === user.id) {
    return NextResponse.json({ gameId: game.id });
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(gameParticipants)
      .where(and(eq(gameParticipants.gameId, game.id), eq(gameParticipants.userId, user.id)))
      .limit(1);

    if (existing[0]) {
      await tx
        .update(gameParticipants)
        .set({ status: "joined", joinedAt: existing[0].joinedAt ?? now, lastSeenAt: now })
        .where(eq(gameParticipants.id, existing[0].id));
    } else {
      await tx.insert(gameParticipants).values({
        id: newId(),
        gameId: game.id,
        userId: user.id,
        status: "joined",
        joinedAt: now,
        lastSeenAt: now,
      });
    }

    await tx
      .update(games)
      .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
      .where(eq(games.id, game.id));
  });

  return NextResponse.json({ gameId: game.id });
}
