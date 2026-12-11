import { NextResponse } from "next/server";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import { games, questions, scoreEvents } from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import { newId } from "@/src/lib/ids";

const correctionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("undo_last_ruling"),
    reopenQuestionOnBoard: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("revert_event"),
    eventId: z.string().min(1),
    reopenQuestionOnBoard: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("manual_adjustment"),
    userId: z.string().min(1),
    delta: z.number().int().min(-100000).max(100000),
    note: z.string().trim().min(1).max(300),
  }),
]);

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
  if (!access.game || !access.isGameMaster) {
    return NextResponse.json({ error: "Only the Game Master can adjust scores" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = correctionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid correction payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const now = new Date();

  try {
    await db.transaction(async (tx) => {
      if (payload.action === "manual_adjustment") {
        await tx.insert(scoreEvents).values({
          id: newId(),
          gameId,
          userId: payload.userId,
          delta: payload.delta,
          reason: "manual_adjustment",
          note: payload.note,
          createdByUserId: user.id,
        });
      } else {
        const targetRows =
          payload.action === "undo_last_ruling"
            ? await tx
                .select()
                .from(scoreEvents)
                .where(
                  and(eq(scoreEvents.gameId, gameId), isNull(scoreEvents.revertedByEventId)),
                )
                .orderBy(desc(scoreEvents.createdAt))
                .limit(1)
            : await tx
                .select()
                .from(scoreEvents)
                .where(
                  and(
                    eq(scoreEvents.id, payload.eventId),
                    eq(scoreEvents.gameId, gameId),
                    isNull(scoreEvents.revertedByEventId),
                  ),
                )
                .limit(1);

        const target = targetRows[0];
        if (!target) {
          throw new Error("No active score event found to revert");
        }

        const reversalId = newId();
        await tx
          .update(scoreEvents)
          .set({ revertedByEventId: reversalId })
          .where(eq(scoreEvents.id, target.id));

        if (payload.reopenQuestionOnBoard && target.questionId && target.reason === "correct") {
          await tx
            .update(questions)
            .set({ status: "available", answeredByUserId: null })
            .where(eq(questions.id, target.questionId));
        }
      }

      await tx
        .update(games)
        .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
        .where(eq(games.id, gameId));
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Score correction failed" },
      { status: 400 },
    );
  }
}
