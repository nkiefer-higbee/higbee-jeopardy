"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  MapPin,
  Play,
  Plus,
  Save,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { DoublePlacement } from "@/src/db/schema";

const POINT_TIERS = [100, 200, 300, 400, 500] as const;

export interface EditorQuestion {
  id: string;
  categoryId: string;
  prompt: string;
  answer: string;
  pointValue: number;
  sortOrder: number;
  isDoublePoints: boolean;
  doublePlacement: DoublePlacement;
}

export interface EditorCategory {
  id: string;
  roundId: string;
  name: string;
  sortOrder: number;
  randomDoubleCount: number;
  questions: EditorQuestion[];
}

export interface EditorRound {
  id: string;
  roundNumber: number;
  title: string;
  status: string;
  categories: EditorCategory[];
}

export interface EditorGame {
  id: string;
  title: string;
  joinCode: string;
  status: string;
  buzzDelaySeconds: number;
  answerTimeSeconds: number;
  finalAnswerTimeSeconds: number;
  wrongAnswerPenalty: boolean;
  finalRoundEnabled: boolean;
}

export interface EditorFinalRound {
  categoryName: string;
  prompt: string;
  answer: string;
}

interface LibraryGame {
  id: string;
  title: string;
  rounds: Array<{
    id: string;
    title: string;
    roundNumber: number;
    categories: Array<{
      id: string;
      name: string;
      questions: Array<{
        id: string;
        prompt: string;
        answer: string;
        pointValue: number;
        isDoublePoints: boolean;
      }>;
    }>;
  }>;
}

interface GameEditorClientProps {
  initialGame: EditorGame;
  initialRounds: EditorRound[];
  initialFinalRound: EditorFinalRound;
}

export function GameEditorClient({
  initialGame,
  initialRounds,
  initialFinalRound,
}: GameEditorClientProps) {
  const [game, setGame] = useState(initialGame);
  const [rounds, setRounds] = useState(initialRounds);
  const [finalRound, setFinalRound] = useState(initialFinalRound);
  const [selectedRoundId, setSelectedRoundId] = useState<string>(initialRounds[0]?.id ?? "");

  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newCategoryName, setNewCategoryName] = useState("");
  const [addingQuestionCatId, setAddingQuestionCatId] = useState<string | null>(null);
  const [qPrompt, setQPrompt] = useState("");
  const [qAnswer, setQAnswer] = useState("");
  const [qPoints, setQPoints] = useState<number>(100);
  const [qDouble, setQDouble] = useState(false);
  const [qDoublePlacement, setQDoublePlacement] = useState<DoublePlacement>("fixed");

  const [editingQuestion, setEditingQuestion] = useState<EditorQuestion | null>(null);

  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [libraryGames, setLibraryGames] = useState<LibraryGame[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [copyTargetCategoryId, setCopyTargetCategoryId] = useState<string>("");

  const activeRound = rounds.find((r) => r.id === selectedRoundId) ?? rounds[0] ?? null;

  const reloadEditor = useCallback(async () => {
    const res = await fetch(`/api/games/${game.id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setGame(data.game);
    setRounds(data.rounds);
    if (data.finalRound) {
      setFinalRound({
        categoryName: data.finalRound.categoryName,
        prompt: data.finalRound.prompt,
        answer: data.finalRound.answer,
      });
    }
    if (
      data.rounds.length > 0 &&
      !data.rounds.some((r: EditorRound) => r.id === selectedRoundId)
    ) {
      setSelectedRoundId(data.rounds[0].id);
    }
  }, [game.id, selectedRoundId]);

  async function runAuthoring(payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/games/${game.id}/authoring`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Action failed");
        setBusy(false);
        return null;
      }
      await reloadEditor();
      setBusy(false);
      return data;
    } catch {
      setError("Network error while saving.");
      setBusy(false);
      return null;
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSaved(false);
    setError(null);
    try {
      const res = await fetch(`/api/games/${game.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: game.title,
          buzzDelaySeconds: game.buzzDelaySeconds,
          answerTimeSeconds: game.answerTimeSeconds,
          finalAnswerTimeSeconds: game.finalAnswerTimeSeconds,
          wrongAnswerPenalty: game.wrongAnswerPenalty,
          finalRoundEnabled: game.finalRoundEnabled,
          finalRound,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to save settings");
      } else {
        setSettingsSaved(true);
        setTimeout(() => setSettingsSaved(false), 2000);
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAddRound() {
    const nextNumber = rounds.length + 1;
    const data = await runAuthoring({
      action: "create_round",
      title: `Round ${nextNumber}`,
    });
    if (data?.round?.id) {
      setSelectedRoundId(data.round.id);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRound || !newCategoryName.trim()) return;
    await runAuthoring({
      action: "create_category",
      roundId: activeRound.id,
      name: newCategoryName.trim(),
      randomDoubleCount: 0,
    });
    setNewCategoryName("");
  }

  function startAddQuestion(cat: EditorCategory) {
    const usedPoints = new Set(
      cat.questions
        .filter((q) => !(q.isDoublePoints && q.doublePlacement === "random_replace"))
        .map((q) => q.pointValue),
    );
    const nextPoints = POINT_TIERS.find((p) => !usedPoints.has(p)) ?? 100;
    setAddingQuestionCatId(cat.id);
    setQPrompt("");
    setQAnswer("");
    setQPoints(nextPoints);
    setQDouble(false);
    setQDoublePlacement("fixed");
  }

  async function handleCreateQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!addingQuestionCatId || !qPrompt.trim() || !qAnswer.trim()) return;
    await runAuthoring({
      action: "create_question",
      categoryId: addingQuestionCatId,
      prompt: qPrompt.trim(),
      answer: qAnswer.trim(),
      pointValue: qPoints,
      isDoublePoints: qDouble,
      doublePlacement: qDouble ? qDoublePlacement : "fixed",
    });
    setAddingQuestionCatId(null);
  }

  async function handleUpdateQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!editingQuestion) return;
    await runAuthoring({
      action: "update_question",
      questionId: editingQuestion.id,
      prompt: editingQuestion.prompt,
      answer: editingQuestion.answer,
      pointValue: editingQuestion.pointValue,
      isDoublePoints: editingQuestion.isDoublePoints,
      doublePlacement: editingQuestion.isDoublePoints ? editingQuestion.doublePlacement : "fixed",
    });
    setEditingQuestion(null);
  }

  async function handleMoveQuestion(cat: EditorCategory, index: number, direction: -1 | 1) {
    const boardQs = cat.questions.filter(
      (q) => !(q.isDoublePoints && q.doublePlacement === "random_replace"),
    );
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= boardQs.length) return;
    const ids = boardQs.map((q) => q.id);
    [ids[index], ids[nextIndex]] = [ids[nextIndex], ids[index]];
    await runAuthoring({
      action: "reorder_questions",
      categoryId: cat.id,
      orderedQuestionIds: ids,
      syncPointTiers: true,
    });
  }

  async function openCopyModal() {
    setCopyModalOpen(true);
    setLoadingLibrary(true);
    if (activeRound?.categories[0]) {
      setCopyTargetCategoryId(activeRound.categories[0].id);
    }
    try {
      const res = await fetch("/api/games/library", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setLibraryGames(data.games ?? []);
      }
    } finally {
      setLoadingLibrary(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
          >
            <ArrowLeft className="h-4 w-4" />
            Dashboard
          </Link>
          <div>
            <h1 className="text-xl font-extrabold text-white">{game.title}</h1>
            <p className="text-xs text-slate-400">
              Join Code: <span className="font-mono text-amber-300">{game.joinCode}</span>
            </p>
          </div>
        </div>

        <Link
          href={`/games/${game.id}/play`}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 shadow-lg shadow-amber-500/20 transition"
        >
          <Play className="h-4 w-4" />
          Open Host Room
        </Link>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Game Settings & Final Round */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-amber-300">
            Game Settings &amp; Final Round
          </h2>
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 border border-slate-700 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 transition cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {savingSettings ? "Saving..." : settingsSaved ? "Saved!" : "Save Settings"}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Game Title</label>
            <input
              type="text"
              value={game.title}
              onChange={(e) => setGame({ ...game, title: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Bell Delay (sec)</label>
            <input
              type="number"
              min={0}
              max={30}
              value={game.buzzDelaySeconds}
              onChange={(e) => setGame({ ...game, buzzDelaySeconds: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Answer Timer (sec)</label>
            <input
              type="number"
              min={3}
              max={120}
              value={game.answerTimeSeconds}
              onChange={(e) => setGame({ ...game, answerTimeSeconds: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Final Timer (sec)</label>
            <input
              type="number"
              min={10}
              max={300}
              value={game.finalAnswerTimeSeconds}
              onChange={(e) =>
                setGame({ ...game, finalAnswerTimeSeconds: Number(e.target.value) })
              }
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={game.wrongAnswerPenalty}
              onChange={(e) => setGame({ ...game, wrongAnswerPenalty: e.target.checked })}
              className="h-4 w-4 accent-amber-400"
            />
            Deduct points on wrong answer
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={game.finalRoundEnabled}
              onChange={(e) => setGame({ ...game, finalRoundEnabled: e.target.checked })}
              className="h-4 w-4 accent-amber-400"
            />
            Enable optional Final Betting Round
          </label>
        </div>

        {game.finalRoundEnabled && (
          <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Final Category</label>
              <input
                type="text"
                value={finalRound.categoryName}
                onChange={(e) => setFinalRound({ ...finalRound, categoryName: e.target.value })}
                placeholder="Company History"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Final Question Prompt</label>
              <input
                type="text"
                value={finalRound.prompt}
                onChange={(e) => setFinalRound({ ...finalRound, prompt: e.target.value })}
                placeholder="Enter the final clue..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Final Reference Answer (GM only)
              </label>
              <input
                type="text"
                value={finalRound.answer}
                onChange={(e) => setFinalRound({ ...finalRound, answer: e.target.value })}
                placeholder="Expected answer..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>
        )}
      </form>

      {/* Rounds Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {rounds.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedRoundId(r.id)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                activeRound?.id === r.id
                  ? "bg-amber-400 text-slate-950"
                  : "border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
              }`}
            >
              {r.title}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={handleAddRound}
            className="inline-flex items-center gap-1 rounded-xl border border-dashed border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:border-amber-400 hover:text-amber-300 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Round
          </button>
        </div>

        {activeRound && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openCopyModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-amber-300 hover:bg-slate-800 transition cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy from Previous Round / Game
            </button>
            {rounds.length > 1 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => runAuthoring({ action: "delete_round", roundId: activeRound.id })}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Round
              </button>
            )}
          </div>
        )}
      </div>

      {/* Categories & Questions in Active Round */}
      {activeRound && (
        <div className="space-y-5">
          <form onSubmit={handleAddCategory} className="flex gap-2 max-w-md">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="New category name..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !newCategoryName.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 border border-slate-700 px-4 py-2 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-50 transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Category
            </button>
          </form>

          {activeRound.categories.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center text-sm text-slate-400">
              Add categories above or copy categories from a previous round/game to build your board.
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              {activeRound.categories.map((cat) => {
                const boardQuestions = cat.questions.filter(
                  (q) => !(q.isDoublePoints && q.doublePlacement === "random_replace"),
                );
                const randomDoubleQuestions = cat.questions.filter(
                  (q) => q.isDoublePoints && q.doublePlacement === "random_replace",
                );
                const fixedDoubleCount = boardQuestions.filter((q) => q.isDoublePoints).length;
                const regularCount = boardQuestions.filter((q) => !q.isDoublePoints).length;

                return (
                <div
                  key={cat.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <h3 className="text-base font-extrabold text-amber-300 uppercase tracking-wide">
                      {cat.name}
                    </h3>
                    <div className="flex items-center gap-2">
                      {fixedDoubleCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-400/35 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                          <MapPin className="h-3 w-3" />
                          {fixedDoubleCount} Fixed 2x
                        </span>
                      )}
                      {randomDoubleQuestions.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-400/15 border border-fuchsia-400/35 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-300">
                          <Shuffle className="h-3 w-3" />
                          {randomDoubleQuestions.length} Random 2x
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAuthoring({ action: "delete_category", categoryId: cat.id })
                        }
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 transition cursor-pointer"
                        title="Delete category"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Board Questions List */}
                  <div className="space-y-2.5">
                    {boardQuestions.map((q, idx) => (
                      <div
                        key={q.id}
                        className={`rounded-xl border p-3.5 space-y-2 ${
                          q.isDoublePoints
                            ? "border-amber-400/40 bg-amber-950/15"
                            : "border-slate-800 bg-slate-950/70"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-blue-950 border border-blue-700/50 px-2.5 py-0.5 text-xs font-extrabold text-amber-300">
                              {q.pointValue}
                            </span>
                            {q.isDoublePoints && (
                              <span
                                className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-[11px] font-bold text-amber-300"
                                title={`Always appears at the ${q.pointValue} pt slot (worth ${q.pointValue * 2} pts)`}
                              >
                                <MapPin className="h-3 w-3" />
                                2x · Fixed at {q.pointValue} pts ({q.pointValue * 2} pts)
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy || idx === 0}
                              onClick={() => handleMoveQuestion(cat, idx, -1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30 cursor-pointer"
                              title="Move up (reorders point tier)"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy || idx === boardQuestions.length - 1}
                              onClick={() => handleMoveQuestion(cat, idx, 1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30 cursor-pointer"
                              title="Move down (reorders point tier)"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingQuestion(q)}
                              className="rounded px-2 py-1 text-xs font-medium text-sky-300 hover:bg-slate-800 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAuthoring({ action: "delete_question", questionId: q.id })
                              }
                              className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                              title="Delete question"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="text-sm text-white">{q.prompt}</p>
                        <p className="text-xs text-emerald-400/90">Answer: {q.answer}</p>

                        {activeRound.categories.length > 1 && (
                          <div className="pt-1 flex items-center gap-2">
                            <span className="text-[11px] text-slate-500">Move to category:</span>
                            <select
                              value={cat.id}
                              onChange={(e) => {
                                if (e.target.value !== cat.id) {
                                  runAuthoring({
                                    action: "reassign_question",
                                    questionId: q.id,
                                    targetCategoryId: e.target.value,
                                  });
                                }
                              }}
                              className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300"
                            >
                              {activeRound.categories.map((target) => (
                                <option key={target.id} value={target.id}>
                                  {target.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Extra Random-Replacement 2x Questions */}
                  {randomDoubleQuestions.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-dashed border-fuchsia-500/30">
                      <div className="flex flex-col gap-0.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fuchsia-300">
                          <Shuffle className="h-3.5 w-3.5" />
                          Extra 2x Questions (Random Replacement)
                        </span>
                        <p className="text-[11px] text-slate-400">
                          When the round starts, each extra 2x question randomly replaces one regular
                          question above and takes its point slot (worth 2x).
                        </p>
                        {randomDoubleQuestions.length > regularCount && (
                          <p className="text-[11px] font-medium text-amber-300">
                            Heads up: you have {randomDoubleQuestions.length} extra 2x questions but
                            only {regularCount} regular question{regularCount === 1 ? "" : "s"} to
                            replace.
                          </p>
                        )}
                      </div>

                      {randomDoubleQuestions.map((q) => (
                        <div
                          key={q.id}
                          className="rounded-xl border border-dashed border-fuchsia-400/45 bg-fuchsia-950/15 p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-400/20 border border-fuchsia-400/40 px-2.5 py-0.5 text-[11px] font-bold text-fuchsia-200">
                              <Shuffle className="h-3 w-3" />
                              2x · Replaces Random Question
                            </span>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingQuestion(q)}
                                className="rounded px-2 py-1 text-xs font-medium text-sky-300 hover:bg-slate-800 cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAuthoring({ action: "delete_question", questionId: q.id })
                                }
                                className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                                title="Delete question"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-sm text-white">{q.prompt}</p>
                          <p className="text-xs text-emerald-400/90">Answer: {q.answer}</p>

                          {activeRound.categories.length > 1 && (
                            <div className="pt-1 flex items-center gap-2">
                              <span className="text-[11px] text-slate-500">Move to category:</span>
                              <select
                                value={cat.id}
                                onChange={(e) => {
                                  if (e.target.value !== cat.id) {
                                    runAuthoring({
                                      action: "reassign_question",
                                      questionId: q.id,
                                      targetCategoryId: e.target.value,
                                    });
                                  }
                                }}
                                className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300"
                              >
                                {activeRound.categories.map((target) => (
                                  <option key={target.id} value={target.id}>
                                    {target.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add Question Form */}
                  {addingQuestionCatId === cat.id ? (
                    <form
                      onSubmit={handleCreateQuestion}
                      className="rounded-xl border border-amber-400/30 bg-slate-950 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {!(qDouble && qDoublePlacement === "random_replace") ? (
                          <select
                            value={qPoints}
                            onChange={(e) => setQPoints(Number(e.target.value))}
                            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-amber-300"
                          >
                            {POINT_TIERS.map((p) => (
                              <option key={p} value={p}>
                                {p} pts{qDouble ? ` (→ ${p * 2} pts)` : ""}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-400/40 bg-fuchsia-400/15 px-2.5 py-1.5 text-xs font-bold text-fuchsia-200">
                            <Shuffle className="h-3.5 w-3.5" />
                            Random Slot (2x)
                          </span>
                        )}
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={qDouble}
                            onChange={(e) => setQDouble(e.target.checked)}
                            className="h-3.5 w-3.5 accent-amber-400"
                          />
                          <Sparkles className="h-3.5 w-3.5" />
                          Double-Point Question (2x)
                        </label>
                      </div>

                      {qDouble && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => setQDoublePlacement("fixed")}
                            className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                              qDoublePlacement === "fixed"
                                ? "border-amber-400 bg-amber-400/15 text-amber-100"
                                : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold">
                              <MapPin className="h-3.5 w-3.5 text-amber-400" />
                              Fixed Position
                            </div>
                            <p className="mt-1 text-[11px] leading-snug opacity-80">
                              Appears at the selected point tier ({qPoints} pts → {qPoints * 2} pts).
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setQDoublePlacement("random_replace")}
                            className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                              qDoublePlacement === "random_replace"
                                ? "border-fuchsia-400 bg-fuchsia-400/15 text-fuchsia-100"
                                : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold">
                              <Shuffle className="h-3.5 w-3.5 text-fuchsia-400" />
                              Random Replacement
                            </div>
                            <p className="mt-1 text-[11px] leading-snug opacity-80">
                              Extra question that randomly takes the place of a regular question in
                              this category.
                            </p>
                          </button>
                        </div>
                      )}
                      <textarea
                        required
                        rows={2}
                        value={qPrompt}
                        onChange={(e) => setQPrompt(e.target.value)}
                        placeholder="Question clue shown to all players..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                      />
                      <input
                        type="text"
                        required
                        value={qAnswer}
                        onChange={(e) => setQAnswer(e.target.value)}
                        placeholder="Correct answer (GM reference only)..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={busy}
                          className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
                        >
                          Save Question
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingQuestionCatId(null)}
                          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startAddQuestion(cat)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-700 py-2 text-xs font-semibold text-slate-300 hover:border-amber-400 hover:text-amber-300 transition cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Question
                    </button>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Edit Question Modal */}
      {editingQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleUpdateQuestion}
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Edit Question</h3>
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {!(editingQuestion.isDoublePoints && editingQuestion.doublePlacement === "random_replace") ? (
                <select
                  value={editingQuestion.pointValue}
                  onChange={(e) =>
                    setEditingQuestion({ ...editingQuestion, pointValue: Number(e.target.value) })
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-bold text-amber-300"
                >
                  {POINT_TIERS.map((p) => (
                    <option key={p} value={p}>
                      {p} pts{editingQuestion.isDoublePoints ? ` (→ ${p * 2} pts)` : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-fuchsia-400/40 bg-fuchsia-400/15 px-3 py-1.5 text-xs font-bold text-fuchsia-200">
                  <Shuffle className="h-3.5 w-3.5" />
                  Random Slot (2x)
                </span>
              )}
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingQuestion.isDoublePoints}
                  onChange={(e) =>
                    setEditingQuestion({ ...editingQuestion, isDoublePoints: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-400"
                />
                <Sparkles className="h-3.5 w-3.5" />
                Double-Point Question (2x)
              </label>
            </div>

            {editingQuestion.isDoublePoints && (
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() =>
                    setEditingQuestion({ ...editingQuestion, doublePlacement: "fixed" })
                  }
                  className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                    editingQuestion.doublePlacement === "fixed"
                      ? "border-amber-400 bg-amber-400/15 text-amber-100"
                      : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <MapPin className="h-3.5 w-3.5 text-amber-400" />
                    Fixed Position
                  </div>
                  <p className="mt-1 text-[11px] leading-snug opacity-80">
                    Appears at the selected point tier ({editingQuestion.pointValue} pts →{" "}
                    {editingQuestion.pointValue * 2} pts).
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditingQuestion({ ...editingQuestion, doublePlacement: "random_replace" })
                  }
                  className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                    editingQuestion.doublePlacement === "random_replace"
                      ? "border-fuchsia-400 bg-fuchsia-400/15 text-fuchsia-100"
                      : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Shuffle className="h-3.5 w-3.5 text-fuchsia-400" />
                    Random Replacement
                  </div>
                  <p className="mt-1 text-[11px] leading-snug opacity-80">
                    Extra question that randomly takes the place of a regular question in this
                    category.
                  </p>
                </button>
              </div>
            )}
            <div>
              <label className="block text-xs text-slate-400 mb-1">Question Prompt</label>
              <textarea
                rows={3}
                required
                value={editingQuestion.prompt}
                onChange={(e) => setEditingQuestion({ ...editingQuestion, prompt: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Reference Answer</label>
              <input
                type="text"
                required
                value={editingQuestion.answer}
                onChange={(e) => setEditingQuestion({ ...editingQuestion, answer: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Copy from Previous Round / Game Modal */}
      {copyModalOpen && activeRound && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 p-5">
              <div>
                <h3 className="text-base font-bold text-white">
                  Copy Category or Question into {activeRound.title}
                </h3>
                <p className="text-xs text-slate-400">
                  Browse any previous game or round to clone full categories or individual questions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {activeRound.categories.length > 0 && (
              <div className="border-b border-slate-800 bg-slate-950/60 px-5 py-3 flex items-center gap-3">
                <span className="text-xs text-slate-400">Target category for copied questions:</span>
                <select
                  value={copyTargetCategoryId}
                  onChange={(e) => setCopyTargetCategoryId(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
                >
                  {activeRound.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {loadingLibrary ? (
                <p className="text-center text-sm text-slate-400">Loading your game library...</p>
              ) : libraryGames.length === 0 ? (
                <p className="text-center text-sm text-slate-400">No games found in library.</p>
              ) : (
                libraryGames.map((libGame) => (
                  <div key={libGame.id} className="space-y-3">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                      {libGame.title}
                    </h4>
                    {libGame.rounds.map((libRound) => (
                      <div
                        key={libRound.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3"
                      >
                        <p className="text-xs font-semibold text-slate-300">{libRound.title}</p>
                        {libRound.categories.length === 0 ? (
                          <p className="text-xs text-slate-500">No categories.</p>
                        ) : (
                          libRound.categories.map((libCat) => (
                            <div
                              key={libCat.id}
                              className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-white">
                                  {libCat.name} ({libCat.questions.length} Qs)
                                </span>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    await runAuthoring({
                                      action: "copy_category",
                                      sourceCategoryId: libCat.id,
                                      targetRoundId: activeRound.id,
                                    });
                                    setCopyModalOpen(false);
                                  }}
                                  className="rounded-lg bg-amber-400 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                                >
                                  Copy Category
                                </button>
                              </div>
                              {libCat.questions.length > 0 && (
                                <div className="space-y-1.5 pt-1">
                                  {libCat.questions.map((libQ) => (
                                    <div
                                      key={libQ.id}
                                      className="flex items-center justify-between gap-3 rounded-md bg-slate-950 px-2.5 py-1.5 text-xs"
                                    >
                                      <span className="truncate text-slate-300">
                                        <strong className="text-amber-300 mr-1.5">
                                          {libQ.pointValue}
                                        </strong>
                                        {libQ.prompt}
                                      </span>
                                      {copyTargetCategoryId && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={async () => {
                                            await runAuthoring({
                                              action: "copy_question",
                                              sourceQuestionId: libQ.id,
                                              targetCategoryId: copyTargetCategoryId,
                                            });
                                            setCopyModalOpen(false);
                                          }}
                                          className="shrink-0 rounded border border-slate-700 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-slate-800 cursor-pointer"
                                        >
                                          Copy Q
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
