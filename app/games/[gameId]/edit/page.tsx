import { Suspense } from "react";
import { redirect } from "next/navigation";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/src/db";
import { categories, finalRounds, questions, rounds } from "@/src/db/schema";
import { checkGameAccess, requireUser } from "@/src/lib/dal";
import { AppHeader } from "@/src/components/AppHeader";
import { GameEditorClient } from "@/src/components/GameEditorClient";

interface EditGamePageProps {
  params: Promise<{ gameId: string }>;
}

async function EditGameContent({ params }: EditGamePageProps) {
  const { gameId } = await params;
  const user = await requireUser();
  const access = await checkGameAccess(gameId, user.id);

  if (!access.game || !access.isGameMaster) {
    redirect("/dashboard");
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
    id: round.id,
    roundNumber: round.roundNumber,
    title: round.title,
    status: round.status,
    categories: gameCategories
      .filter((c) => c.roundId === round.id)
      .map((cat) => ({
        id: cat.id,
        roundId: cat.roundId,
        name: cat.name,
        sortOrder: cat.sortOrder,
        randomDoubleCount: cat.randomDoubleCount,
        questions: gameQuestions
          .filter((q) => q.categoryId === cat.id)
          .map((q) => ({
            id: q.id,
            categoryId: q.categoryId,
            prompt: q.prompt,
            answer: q.answer,
            pointValue: q.pointValue,
            sortOrder: q.sortOrder,
            isDoublePoints: q.isDoublePoints,
            doublePlacement: q.doublePlacement,
          })),
      })),
  }));

  const fr = finalRoundRows[0];

  return (
    <>
      <AppHeader user={user} />
      <GameEditorClient
        initialGame={{
          id: access.game.id,
          title: access.game.title,
          joinCode: access.game.joinCode,
          status: access.game.status,
          buzzDelaySeconds: access.game.buzzDelaySeconds,
          answerTimeSeconds: access.game.answerTimeSeconds,
          finalAnswerTimeSeconds: access.game.finalAnswerTimeSeconds,
          wrongAnswerPenalty: access.game.wrongAnswerPenalty,
          finalRoundEnabled: access.game.finalRoundEnabled,
        }}
        initialRounds={nestedRounds}
        initialFinalRound={{
          categoryName: fr?.categoryName ?? "Final Round",
          prompt: fr?.prompt ?? "",
          answer: fr?.answer ?? "",
        }}
      />
    </>
  );
}

export default function EditGamePage(props: EditGamePageProps) {
  return (
    <div className="min-h-screen bg-slate-950">
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
            Loading game editor...
          </div>
        }
      >
        <EditGameContent params={props.params} />
      </Suspense>
    </div>
  );
}
