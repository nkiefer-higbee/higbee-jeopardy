import { NextResponse } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import {
  activeQuestionState,
  finalRounds,
  finalRoundSubmissions,
  gameParticipants,
  games,
  scoreEvents,
} from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import { computeFinalRoundDelta, validateFinalWager } from "@/src/lib/game-rules";
import { newId } from "@/src/lib/ids";

const finalActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start_final_round") }),
  z.object({ action: z.literal("submit_wager"), wager: z.number().int().min(0) }),
  z.object({ action: z.literal("reveal_final_question") }),
  z.object({ action: z.literal("submit_answer"), answerText: z.string().trim().max(1000) }),
  z.object({ action: z.literal("begin_grading") }),
  z.object({
    action: z.literal("grade_submission"),
    userId: z.string().min(1),
    isCorrect: z.boolean(),
  }),
  z.object({ action: z.literal("finalize_final_round") }),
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
  if (!access.game || (!access.isGameMaster && !access.participant)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = finalActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid final round action", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const gmOnlyActions = [
    "start_final_round",
    "reveal_final_question",
    "begin_grading",
    "grade_submission",
    "finalize_final_round",
  ];
  if (gmOnlyActions.includes(payload.action) && !access.isGameMaster) {
    return NextResponse.json({ error: "Only the Game Master can perform this action" }, { status: 403 });
  }

  const now = new Date();

  try {
    await db.transaction(async (tx) => {
      const [game] = await tx.select().from(games).where(eq(games.id, gameId)).limit(1);
      if (!game) throw new Error("Game not found");

      const [fr] = await tx
        .select()
        .from(finalRounds)
        .where(eq(finalRounds.gameId, gameId))
        .limit(1);
      if (!fr) throw new Error("Final round is not configured for this game");

      switch (payload.action) {
        case "start_final_round": {
          if (!game.finalRoundEnabled) {
            throw new Error("Final round is disabled in game settings");
          }
          if (!fr.prompt.trim()) {
            throw new Error("Configure a Final Round question in Edit Board before starting");
          }

          await tx
            .update(activeQuestionState)
            .set({
              questionId: null,
              phase: "board",
              prepareDeadlineAt: null,
              buzzOpensAt: null,
              activeBuzzerUserId: null,
              buzzedAt: null,
              answerExpiresAt: null,
              lockedOutUserIds: [],
              updatedAt: now,
            })
            .where(eq(activeQuestionState.gameId, gameId));

          await tx
            .update(gameParticipants)
            .set({ pollMode: "low", highPollAckVersion: 0 })
            .where(eq(gameParticipants.gameId, gameId));

          await tx
            .update(finalRounds)
            .set({ phase: "wager", answerExpiresAt: null, updatedAt: now })
            .where(eq(finalRounds.gameId, gameId));

          await tx
            .update(games)
            .set({
              status: "final_round",
              stateVersion: sql`${games.stateVersion} + 1`,
              updatedAt: now,
            })
            .where(eq(games.id, gameId));
          break;
        }

        case "submit_wager": {
          if (access.isGameMaster) throw new Error("Game Master cannot submit a player wager");
          if (fr.phase !== "wager") throw new Error("Wagering is closed");

          const activeEvents = await tx
            .select({ delta: scoreEvents.delta })
            .from(scoreEvents)
            .where(
              and(
                eq(scoreEvents.gameId, gameId),
                eq(scoreEvents.userId, user.id),
                isNull(scoreEvents.revertedByEventId),
              ),
            );
          const currentScore = activeEvents.reduce((sum, ev) => sum + ev.delta, 0);
          const check = validateFinalWager(payload.wager, currentScore);
          if (!check.valid) {
            throw new Error(check.error);
          }

          await tx
            .insert(finalRoundSubmissions)
            .values({
              id: newId(),
              gameId,
              userId: user.id,
              wager: payload.wager,
              wagerLockedAt: now,
            })
            .onConflictDoUpdate({
              target: [finalRoundSubmissions.gameId, finalRoundSubmissions.userId],
              set: {
                wager: payload.wager,
                wagerLockedAt: now,
              },
            });

          await tx
            .update(games)
            .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
            .where(eq(games.id, gameId));
          break;
        }

        case "reveal_final_question": {
          if (fr.phase !== "wager") throw new Error("Final round must be in wager phase");
          const answerExpiresAt = new Date(now.getTime() + game.finalAnswerTimeSeconds * 1000);

          await tx
            .update(finalRounds)
            .set({ phase: "answering", answerExpiresAt, updatedAt: now })
            .where(eq(finalRounds.gameId, gameId));

          await tx
            .update(games)
            .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
            .where(eq(games.id, gameId));
          break;
        }

        case "submit_answer": {
          if (access.isGameMaster) throw new Error("Game Master cannot submit a player answer");
          if (fr.phase !== "answering") throw new Error("Final answer submission is closed");

          await tx
            .insert(finalRoundSubmissions)
            .values({
              id: newId(),
              gameId,
              userId: user.id,
              wager: 0,
              answerText: payload.answerText,
              submittedAt: now,
            })
            .onConflictDoUpdate({
              target: [finalRoundSubmissions.gameId, finalRoundSubmissions.userId],
              set: {
                answerText: payload.answerText,
                submittedAt: now,
              },
            });

          await tx
            .update(games)
            .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
            .where(eq(games.id, gameId));
          break;
        }

        case "begin_grading": {
          if (fr.phase !== "answering") throw new Error("Final round must be in answering phase");
          await tx
            .update(finalRounds)
            .set({ phase: "grading", updatedAt: now })
            .where(eq(finalRounds.gameId, gameId));

          await tx
            .update(games)
            .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
            .where(eq(games.id, gameId));
          break;
        }

        case "grade_submission": {
          if (fr.phase !== "grading") throw new Error("Final round must be in grading phase");

          await tx
            .insert(finalRoundSubmissions)
            .values({
              id: newId(),
              gameId,
              userId: payload.userId,
              wager: 0,
              isCorrect: payload.isCorrect,
              gradedAt: now,
            })
            .onConflictDoUpdate({
              target: [finalRoundSubmissions.gameId, finalRoundSubmissions.userId],
              set: {
                isCorrect: payload.isCorrect,
                gradedAt: now,
              },
            });

          await tx
            .update(games)
            .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
            .where(eq(games.id, gameId));
          break;
        }

        case "finalize_final_round": {
          if (fr.phase !== "grading") throw new Error("Final round must be in grading phase");
          const subs = await tx
            .select()
            .from(finalRoundSubmissions)
            .where(eq(finalRoundSubmissions.gameId, gameId));

          for (const sub of subs) {
            if (sub.isCorrect === null) continue;
            const delta = computeFinalRoundDelta(sub.wager, sub.isCorrect);
            await tx.insert(scoreEvents).values({
              id: newId(),
              gameId,
              userId: sub.userId,
              delta,
              reason: sub.isCorrect ? "final_win" : "final_loss",
              note: sub.isCorrect
                ? `Final round correct (+${sub.wager})`
                : `Final round incorrect (-${sub.wager})`,
              createdByUserId: user.id,
            });
          }

          await tx
            .update(finalRounds)
            .set({ phase: "completed", updatedAt: now })
            .where(eq(finalRounds.gameId, gameId));

          await tx
            .update(games)
            .set({
              status: "completed",
              stateVersion: sql`${games.stateVersion} + 1`,
              updatedAt: now,
            })
            .where(eq(games.id, gameId));
          break;
        }
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Final round action failed" },
      { status: 400 },
    );
  }
}
