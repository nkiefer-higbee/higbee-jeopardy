import { NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import { categories, games, questions, rounds } from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import { newId } from "@/src/lib/ids";

const POINT_TIERS = [100, 200, 300, 400, 500] as const;

const authoringActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_round"),
    title: z.string().trim().min(1).max(100),
  }),
  z.object({
    action: z.literal("update_round"),
    roundId: z.string().min(1),
    title: z.string().trim().min(1).max(100),
  }),
  z.object({
    action: z.literal("delete_round"),
    roundId: z.string().min(1),
  }),
  z.object({
    action: z.literal("create_category"),
    roundId: z.string().min(1),
    name: z.string().trim().min(1).max(100),
    randomDoubleCount: z.number().int().min(0).max(5).default(0),
  }),
  z.object({
    action: z.literal("update_category"),
    categoryId: z.string().min(1),
    name: z.string().trim().min(1).max(100).optional(),
    randomDoubleCount: z.number().int().min(0).max(5).optional(),
  }),
  z.object({
    action: z.literal("delete_category"),
    categoryId: z.string().min(1),
  }),
  z.object({
    action: z.literal("create_question"),
    categoryId: z.string().min(1),
    prompt: z.string().trim().min(1).max(2000),
    answer: z.string().trim().min(1).max(1000),
    pointValue: z.number().int().refine((v) => [100, 200, 300, 400, 500].includes(v), {
      message: "Point value must be 100, 200, 300, 400, or 500",
    }),
    isDoublePoints: z.boolean().default(false),
    doublePlacement: z.enum(["fixed", "random_replace"]).default("fixed"),
  }),
  z.object({
    action: z.literal("update_question"),
    questionId: z.string().min(1),
    prompt: z.string().trim().min(1).max(2000).optional(),
    answer: z.string().trim().min(1).max(1000).optional(),
    pointValue: z
      .number()
      .int()
      .refine((v) => [100, 200, 300, 400, 500].includes(v))
      .optional(),
    isDoublePoints: z.boolean().optional(),
    doublePlacement: z.enum(["fixed", "random_replace"]).optional(),
  }),
  z.object({
    action: z.literal("delete_question"),
    questionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("reorder_questions"),
    categoryId: z.string().min(1),
    orderedQuestionIds: z.array(z.string().min(1)).min(1),
    syncPointTiers: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("reassign_question"),
    questionId: z.string().min(1),
    targetCategoryId: z.string().min(1),
  }),
  z.object({
    action: z.literal("copy_category"),
    sourceCategoryId: z.string().min(1),
    targetRoundId: z.string().min(1),
  }),
  z.object({
    action: z.literal("copy_question"),
    sourceQuestionId: z.string().min(1),
    targetCategoryId: z.string().min(1),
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
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = authoringActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid authoring action", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      switch (payload.action) {
        case "create_round": {
          const existing = await tx.select().from(rounds).where(eq(rounds.gameId, gameId));
          const maxNum = existing.reduce((max, r) => Math.max(max, r.roundNumber), 0);
          const [created] = await tx
            .insert(rounds)
            .values({
              id: newId(),
              gameId,
              roundNumber: maxNum + 1,
              title: payload.title,
              status: "setup",
            })
            .returning();
          return { round: created };
        }

        case "update_round": {
          await tx
            .update(rounds)
            .set({ title: payload.title })
            .where(eq(rounds.id, payload.roundId));
          return { updated: true };
        }

        case "delete_round": {
          await tx.delete(rounds).where(eq(rounds.id, payload.roundId));
          return { deleted: true };
        }

        case "create_category": {
          const existing = await tx
            .select()
            .from(categories)
            .where(eq(categories.roundId, payload.roundId));
          const maxOrder = existing.reduce((max, c) => Math.max(max, c.sortOrder), -1);
          const [created] = await tx
            .insert(categories)
            .values({
              id: newId(),
              roundId: payload.roundId,
              name: payload.name,
              sortOrder: maxOrder + 1,
              randomDoubleCount: payload.randomDoubleCount,
            })
            .returning();
          return { category: created };
        }

        case "update_category": {
          const updates: Partial<typeof categories.$inferInsert> = {};
          if (payload.name !== undefined) updates.name = payload.name;
          if (payload.randomDoubleCount !== undefined) {
            updates.randomDoubleCount = payload.randomDoubleCount;
          }
          await tx.update(categories).set(updates).where(eq(categories.id, payload.categoryId));
          return { updated: true };
        }

        case "delete_category": {
          await tx.delete(categories).where(eq(categories.id, payload.categoryId));
          return { deleted: true };
        }

        case "create_question": {
          const existing = await tx
            .select()
            .from(questions)
            .where(eq(questions.categoryId, payload.categoryId));
          const maxOrder = existing.reduce((max, q) => Math.max(max, q.sortOrder), -1);
          const [created] = await tx
            .insert(questions)
            .values({
              id: newId(),
              categoryId: payload.categoryId,
              prompt: payload.prompt,
              answer: payload.answer,
              pointValue: payload.pointValue,
              sortOrder: maxOrder + 1,
              isDoublePoints: payload.isDoublePoints,
              doublePlacement: payload.isDoublePoints ? payload.doublePlacement : "fixed",
              resolvedDoublePoints: payload.isDoublePoints,
              status: "available",
            })
            .returning();
          return { question: created };
        }

        case "update_question": {
          const updates: Partial<typeof questions.$inferInsert> = {};
          if (payload.prompt !== undefined) updates.prompt = payload.prompt;
          if (payload.answer !== undefined) updates.answer = payload.answer;
          if (payload.pointValue !== undefined) updates.pointValue = payload.pointValue;
          if (payload.isDoublePoints !== undefined) {
            updates.isDoublePoints = payload.isDoublePoints;
            updates.resolvedDoublePoints = payload.isDoublePoints;
            if (!payload.isDoublePoints) {
              updates.doublePlacement = "fixed";
            }
          }
          if (payload.doublePlacement !== undefined && payload.isDoublePoints !== false) {
            updates.doublePlacement = payload.doublePlacement;
          }
          await tx.update(questions).set(updates).where(eq(questions.id, payload.questionId));
          return { updated: true };
        }

        case "delete_question": {
          await tx.delete(questions).where(eq(questions.id, payload.questionId));
          return { deleted: true };
        }

        case "reorder_questions": {
          for (let i = 0; i < payload.orderedQuestionIds.length; i++) {
            const qId = payload.orderedQuestionIds[i];
            const updates: Partial<typeof questions.$inferInsert> = { sortOrder: i };
            if (payload.syncPointTiers && i < POINT_TIERS.length) {
              updates.pointValue = POINT_TIERS[i];
            }
            await tx.update(questions).set(updates).where(eq(questions.id, qId));
          }
          return { reordered: true };
        }

        case "reassign_question": {
          const targetQuestions = await tx
            .select()
            .from(questions)
            .where(eq(questions.categoryId, payload.targetCategoryId));
          const maxOrder = targetQuestions.reduce((max, q) => Math.max(max, q.sortOrder), -1);
          await tx
            .update(questions)
            .set({
              categoryId: payload.targetCategoryId,
              sortOrder: maxOrder + 1,
            })
            .where(eq(questions.id, payload.questionId));
          return { reassigned: true };
        }

        case "copy_category": {
          const [sourceCat] = await tx
            .select()
            .from(categories)
            .where(eq(categories.id, payload.sourceCategoryId))
            .limit(1);
          if (!sourceCat) {
            throw new Error("Source category not found");
          }

          const existingCats = await tx
            .select()
            .from(categories)
            .where(eq(categories.roundId, payload.targetRoundId));
          const maxCatOrder = existingCats.reduce((max, c) => Math.max(max, c.sortOrder), -1);

          const newCatId = newId();
          const [clonedCat] = await tx
            .insert(categories)
            .values({
              id: newCatId,
              roundId: payload.targetRoundId,
              name: sourceCat.name,
              sortOrder: maxCatOrder + 1,
              randomDoubleCount: sourceCat.randomDoubleCount,
            })
            .returning();

          const sourceQuestions = await tx
            .select()
            .from(questions)
            .where(eq(questions.categoryId, sourceCat.id))
            .orderBy(asc(questions.sortOrder), asc(questions.pointValue));

          if (sourceQuestions.length > 0) {
            await tx.insert(questions).values(
              sourceQuestions.map((q, idx) => ({
                id: newId(),
                categoryId: newCatId,
                prompt: q.prompt,
                answer: q.answer,
                pointValue: q.pointValue,
                sortOrder: idx,
                isDoublePoints: q.isDoublePoints,
                doublePlacement: q.doublePlacement,
                resolvedDoublePoints: q.isDoublePoints,
                status: "available" as const,
              })),
            );
          }

          return { category: clonedCat };
        }

        case "copy_question": {
          const [sourceQ] = await tx
            .select()
            .from(questions)
            .where(eq(questions.id, payload.sourceQuestionId))
            .limit(1);
          if (!sourceQ) {
            throw new Error("Source question not found");
          }

          const targetQuestions = await tx
            .select()
            .from(questions)
            .where(eq(questions.categoryId, payload.targetCategoryId));
          const maxOrder = targetQuestions.reduce((max, q) => Math.max(max, q.sortOrder), -1);

          const [clonedQ] = await tx
            .insert(questions)
            .values({
              id: newId(),
              categoryId: payload.targetCategoryId,
              prompt: sourceQ.prompt,
              answer: sourceQ.answer,
              pointValue: sourceQ.pointValue,
              sortOrder: maxOrder + 1,
              isDoublePoints: sourceQ.isDoublePoints,
              doublePlacement: sourceQ.doublePlacement,
              resolvedDoublePoints: sourceQ.isDoublePoints,
              status: "available",
            })
            .returning();

          return { question: clonedQ };
        }
      }
    });

    await db
      .update(games)
      .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
      .where(eq(games.id, gameId));

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save change" },
      { status: 400 },
    );
  }
}
