import { NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import {
  activeQuestionState,
  categories,
  gameParticipants,
  games,
  questions,
  rounds,
  scoreEvents,
} from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import {
  calculateQuestionPoints,
  PREPARE_TIMEOUT_MS,
  resolveCategoryQuestionsForRound,
} from "@/src/lib/game-rules";
import { newId } from "@/src/lib/ids";

const controlActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open_lobby") }),
  z.object({ action: z.literal("start_round"), roundId: z.string().min(1) }),
  z.object({ action: z.literal("select_question"), questionId: z.string().min(1) }),
  z.object({ action: z.literal("reveal_now") }),
  z.object({ action: z.literal("judge_correct") }),
  z.object({ action: z.literal("judge_incorrect") }),
  z.object({ action: z.literal("reopen_buzz") }),
  z.object({ action: z.literal("close_question") }),
  z.object({ action: z.literal("complete_game") }),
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
    return NextResponse.json({ error: "Only the Game Master can control the game" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = controlActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid control action", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const now = new Date();

  try {
    await db.transaction(async (tx) => {
      const [game] = await tx.select().from(games).where(eq(games.id, gameId)).limit(1);
      if (!game) throw new Error("Game not found");

      const bumpVersion = async (gameUpdates: Partial<typeof games.$inferInsert> = {}) => {
        await tx
          .update(games)
          .set({
            ...gameUpdates,
            stateVersion: sql`${games.stateVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(games.id, gameId));
      };

      const resetParticipantsToLowPoll = async () => {
        await tx
          .update(gameParticipants)
          .set({ pollMode: "low", highPollAckVersion: 0 })
          .where(eq(gameParticipants.gameId, gameId));
      };

      switch (payload.action) {
        case "open_lobby": {
          await resetParticipantsToLowPoll();
          await bumpVersion({ status: "lobby" });
          break;
        }

        case "start_round": {
          const [round] = await tx
            .select()
            .from(rounds)
            .where(and(eq(rounds.id, payload.roundId), eq(rounds.gameId, gameId)))
            .limit(1);
          if (!round) throw new Error("Round not found");

          const roundCats = await tx
            .select()
            .from(categories)
            .where(eq(categories.roundId, round.id));

          if (roundCats.length > 0 && round.status === "setup") {
            const catIds = roundCats.map((c) => c.id);
            const roundQuestions = await tx
              .select()
              .from(questions)
              .where(inArray(questions.categoryId, catIds));

            for (const cat of roundCats) {
              const catQs = roundQuestions.filter((q) => q.categoryId === cat.id);
              const resolvedQs = resolveCategoryQuestionsForRound(catQs, cat.randomDoubleCount);
              for (const rq of resolvedQs) {
                await tx
                  .update(questions)
                  .set({
                    pointValue: rq.pointValue,
                    sortOrder: rq.sortOrder,
                    resolvedDoublePoints: rq.resolvedDoublePoints,
                    status: rq.status,
                  })
                  .where(eq(questions.id, rq.id));
              }
            }
          }

          await tx
            .update(rounds)
            .set({ status: "active" })
            .where(eq(rounds.id, round.id));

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

          await resetParticipantsToLowPoll();
          await bumpVersion({ status: "in_progress", activeRoundId: round.id });
          break;
        }

        case "select_question": {
          const [q] = await tx
            .select()
            .from(questions)
            .where(eq(questions.id, payload.questionId))
            .limit(1);
          if (!q || q.status !== "available") {
            throw new Error("Question is not available");
          }

          await tx
            .update(questions)
            .set({ status: "active" })
            .where(eq(questions.id, q.id));

          const prepareDeadlineAt = new Date(now.getTime() + PREPARE_TIMEOUT_MS);

          await tx
            .update(activeQuestionState)
            .set({
              questionId: q.id,
              phase: "preparing_question",
              prepareDeadlineAt,
              buzzOpensAt: null,
              activeBuzzerUserId: null,
              buzzedAt: null,
              answerExpiresAt: null,
              lockedOutUserIds: [],
              updatedAt: now,
            })
            .where(eq(activeQuestionState.gameId, gameId));

          await bumpVersion();
          break;
        }

        case "reveal_now": {
          const [aqs] = await tx
            .select()
            .from(activeQuestionState)
            .where(eq(activeQuestionState.gameId, gameId))
            .limit(1);
          if (!aqs || aqs.phase !== "preparing_question") {
            break;
          }

          const buzzOpensAt = new Date(now.getTime() + game.buzzDelaySeconds * 1000);
          const nextPhase = game.buzzDelaySeconds > 0 ? "revealed_delay" : "buzz_open";

          await tx
            .update(activeQuestionState)
            .set({
              phase: nextPhase,
              prepareDeadlineAt: null,
              buzzOpensAt,
              updatedAt: now,
            })
            .where(eq(activeQuestionState.gameId, gameId));

          await bumpVersion();
          break;
        }

        case "judge_correct": {
          const [aqs] = await tx
            .select()
            .from(activeQuestionState)
            .where(eq(activeQuestionState.gameId, gameId))
            .limit(1);
          if (!aqs || !aqs.questionId || !aqs.activeBuzzerUserId) {
            throw new Error("No player is currently answering");
          }

          const [q] = await tx
            .select()
            .from(questions)
            .where(eq(questions.id, aqs.questionId))
            .limit(1);
          if (!q) throw new Error("Active question not found");

          const points = calculateQuestionPoints(q.pointValue, q.resolvedDoublePoints);

          await tx.insert(scoreEvents).values({
            id: newId(),
            gameId,
            questionId: q.id,
            userId: aqs.activeBuzzerUserId,
            delta: points,
            reason: "correct",
            note: q.resolvedDoublePoints ? "Double-point question correct" : "Correct answer",
            createdByUserId: user.id,
          });

          await tx
            .update(questions)
            .set({ status: "answered", answeredByUserId: aqs.activeBuzzerUserId })
            .where(eq(questions.id, q.id));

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

          await resetParticipantsToLowPoll();
          await bumpVersion();
          break;
        }

        case "judge_incorrect": {
          const [aqs] = await tx
            .select()
            .from(activeQuestionState)
            .where(eq(activeQuestionState.gameId, gameId))
            .limit(1);
          if (!aqs || !aqs.questionId || !aqs.activeBuzzerUserId) {
            throw new Error("No player is currently answering");
          }

          const [q] = await tx
            .select()
            .from(questions)
            .where(eq(questions.id, aqs.questionId))
            .limit(1);
          if (!q) throw new Error("Active question not found");

          const penalty = game.wrongAnswerPenalty
            ? -calculateQuestionPoints(q.pointValue, q.resolvedDoublePoints)
            : 0;

          await tx.insert(scoreEvents).values({
            id: newId(),
            gameId,
            questionId: q.id,
            userId: aqs.activeBuzzerUserId,
            delta: penalty,
            reason: "incorrect",
            note: game.wrongAnswerPenalty ? "Incorrect answer penalty" : "Incorrect answer (0 penalty)",
            createdByUserId: user.id,
          });

          const lockedOut = Array.from(
            new Set([...aqs.lockedOutUserIds, aqs.activeBuzzerUserId]),
          );

          await tx
            .update(activeQuestionState)
            .set({
              phase: "awaiting_gm_reopen",
              activeBuzzerUserId: null,
              buzzedAt: null,
              answerExpiresAt: null,
              lockedOutUserIds: lockedOut,
              updatedAt: now,
            })
            .where(eq(activeQuestionState.gameId, gameId));

          await bumpVersion();
          break;
        }

        case "reopen_buzz": {
          const [aqs] = await tx
            .select()
            .from(activeQuestionState)
            .where(eq(activeQuestionState.gameId, gameId))
            .limit(1);
          if (!aqs || !aqs.questionId) {
            throw new Error("No active question to reopen");
          }

          const lockedOut = aqs.activeBuzzerUserId
            ? Array.from(new Set([...aqs.lockedOutUserIds, aqs.activeBuzzerUserId]))
            : aqs.lockedOutUserIds;

          await tx
            .update(activeQuestionState)
            .set({
              phase: "buzz_open",
              buzzOpensAt: now,
              activeBuzzerUserId: null,
              buzzedAt: null,
              answerExpiresAt: null,
              lockedOutUserIds: lockedOut,
              updatedAt: now,
            })
            .where(eq(activeQuestionState.gameId, gameId));

          await bumpVersion();
          break;
        }

        case "close_question": {
          const [aqs] = await tx
            .select()
            .from(activeQuestionState)
            .where(eq(activeQuestionState.gameId, gameId))
            .limit(1);

          if (aqs?.questionId) {
            await tx
              .update(questions)
              .set({ status: "skipped" })
              .where(and(eq(questions.id, aqs.questionId), eq(questions.status, "active")));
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

          await resetParticipantsToLowPoll();
          await bumpVersion();
          break;
        }

        case "complete_game": {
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
            .update(rounds)
            .set({ status: "completed" })
            .where(and(eq(rounds.gameId, gameId), eq(rounds.status, "active")));

          await resetParticipantsToLowPoll();
          await bumpVersion({ status: "completed" });
          break;
        }
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Control action failed" },
      { status: 400 },
    );
  }
}
