"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Clock,
  Crown,
  Radio,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { getDesiredPollIntervalMs, getDesiredPollMode } from "@/src/lib/game-rules";
import type { LiveGameSnapshot } from "./types";
import { LobbyPanel } from "./LobbyPanel";
import { LeaderboardPanel } from "./LeaderboardPanel";
import { FinalRoundPanel } from "./FinalRoundPanel";

const POINT_TIERS = [100, 200, 300, 400, 500] as const;

interface LiveGameClientProps {
  initialSnapshot: LiveGameSnapshot;
}

export function LiveGameClient({ initialSnapshot }: LiveGameClientProps) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<LiveGameSnapshot>(initialSnapshot);
  const [nowMs, setNowMs] = useState<number>(() => Date.parse(initialSnapshot.serverNow));
  const [buzzing, setBuzzing] = useState(false);
  const [buzzMessage, setBuzzMessage] = useState<string | null>(null);
  const [controlBusy, setControlBusy] = useState(false);
  const [controlError, setControlError] = useState<string | null>(null);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [replayRoundId, setReplayRoundId] = useState<string>(
    initialSnapshot.rounds[0]?.id ?? "",
  );

  const clockOffsetRef = useRef<number>(0);
  const pollAbortRef = useRef<AbortController | null>(null);
  const stateVersionRef = useRef<number>(initialSnapshot.game.stateVersion);
  const statusRef = useRef(initialSnapshot.game.status);
  const phaseRef = useRef(initialSnapshot.activeQuestionState?.phase ?? "board");

  useEffect(() => {
    clockOffsetRef.current = Date.parse(initialSnapshot.serverNow) - Date.now();
  }, [initialSnapshot.serverNow]);

  const isGM = snapshot.viewerRole === "game_master";
  const aqs = snapshot.activeQuestionState;
  const currentPhase = aqs?.phase ?? "board";
  const currentPollMode = getDesiredPollMode(snapshot.game.status, currentPhase);

  useEffect(() => {
    stateVersionRef.current = snapshot.game.stateVersion;
    statusRef.current = snapshot.game.status;
    phaseRef.current = snapshot.activeQuestionState?.phase ?? "board";
  }, [snapshot]);

  useEffect(() => {
    function onVisibility() {
      setIsTabHidden(document.visibilityState === "hidden");
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const fetchFullState = useCallback(
    async (forceFull = false) => {
      const controller = new AbortController();
      pollAbortRef.current?.abort();
      pollAbortRef.current = controller;

      const pollMode = getDesiredPollMode(statusRef.current, phaseRef.current);
      const query = new URLSearchParams({ pollMode });
      if (!forceFull) {
        query.set("sinceVersion", String(stateVersionRef.current));
      }

      try {
        const res = await fetch(`/api/games/${snapshot.game.id}/state?${query.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.serverNow) {
          clockOffsetRef.current = Date.parse(data.serverNow) - Date.now();
          setNowMs(Date.now() + clockOffsetRef.current);
        }
        if (!data.unchanged) {
          setSnapshot(data as LiveGameSnapshot);
          if (data.activeQuestionState?.phase === "board") {
            setBuzzMessage(null);
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          // Ignore transient network glitches; next poll tick will retry.
        }
      }
    },
    [snapshot.game.id],
  );

  // Adaptive sequential polling loop (never overlapping setInterval)
  useEffect(() => {
    const intervalMs = getDesiredPollIntervalMs(snapshot.game.status, currentPhase, isTabHidden);
    if (intervalMs === null) {
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      timerId = setTimeout(async () => {
        if (cancelled) return;
        await fetchFullState(false);
        scheduleNext();
      }, intervalMs);
    };

    // If entering preparing_question, immediately acknowledge high-poll mode without waiting for the previous low-poll delay
    if (currentPhase === "preparing_question") {
      fetchFullState(false).then(() => scheduleNext());
    } else {
      scheduleNext();
    }

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      pollAbortRef.current?.abort();
    };
  }, [snapshot.game.status, currentPhase, isTabHidden, fetchFullState]);

  // Smooth local 100ms ticker for synchronized countdown timers
  useEffect(() => {
    const needsTick =
      currentPhase === "revealed_delay" ||
      currentPhase === "player_answering" ||
      (snapshot.game.status === "final_round" && snapshot.finalRound?.phase === "answering");

    if (!needsTick) return;
    const id = setInterval(() => {
      setNowMs(Date.now() + clockOffsetRef.current);
    }, 100);
    return () => clearInterval(id);
  }, [currentPhase, snapshot.game.status, snapshot.finalRound?.phase]);

  const buzzDelayRemainingMs =
    aqs?.buzzOpensAt ? Math.max(0, Date.parse(aqs.buzzOpensAt) - nowMs) : 0;
  const answerRemainingMs =
    aqs?.answerExpiresAt ? Math.max(0, Date.parse(aqs.answerExpiresAt) - nowMs) : 0;

  const isLockedOut = aqs?.lockedOutUserIds.includes(snapshot.viewerUserId) ?? false;
  const canPlayerBuzz =
    !isGM &&
    snapshot.game.status === "in_progress" &&
    (currentPhase === "buzz_open" ||
      (currentPhase === "revealed_delay" && buzzDelayRemainingMs <= 0)) &&
    !aqs?.activeBuzzer &&
    !isLockedOut;

  // Non-blocking high-priority buzz-in
  const handleBuzz = useCallback(async () => {
    if (!canPlayerBuzz || buzzing) return;
    setBuzzing(true);
    setBuzzMessage(null);

    // Abort any in-flight poll immediately so polling never competes with or delays buzz-in
    pollAbortRef.current?.abort();

    try {
      const res = await fetch(`/api/games/${snapshot.game.id}/buzz`, {
        method: "POST",
        cache: "no-store",
        priority: "high",
      });
      const data = await res.json();
      if (data.won) {
        setBuzzMessage("You rang in first! Give your answer.");
      } else {
        setBuzzMessage(data.reason ?? "Someone else rang in first.");
      }
      await fetchFullState(true);
    } finally {
      setBuzzing(false);
    }
  }, [canPlayerBuzz, buzzing, snapshot.game.id, fetchFullState]);

  // Spacebar shortcut for buzzing in
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (canPlayerBuzz) {
        e.preventDefault();
        handleBuzz();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canPlayerBuzz, handleBuzz]);

  async function sendControl(payload: Record<string, unknown>) {
    setControlBusy(true);
    setControlError(null);
    try {
      const res = await fetch(`/api/games/${snapshot.game.id}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setControlError(data.error ?? "Action failed");
      } else {
        await fetchFullState(true);
      }
    } finally {
      setControlBusy(false);
    }
  }

  async function handleReplayRound(roundId?: string) {
    setControlBusy(true);
    setControlError(null);
    try {
      const res = await fetch(`/api/games/${snapshot.game.id}/replay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(roundId ? { roundId } : {}),
      });
      const data = await res.json();
      if (!res.ok) {
        setControlError(data.error ?? "Failed to start replay");
      } else if (data.game?.id) {
        router.push(`/games/${data.game.id}/play`);
      }
    } finally {
      setControlBusy(false);
    }
  }

  async function startFinalRound() {
    setControlBusy(true);
    setControlError(null);
    try {
      const res = await fetch(`/api/games/${snapshot.game.id}/final`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start_final_round" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setControlError(data.error ?? "Could not start Final Round");
      } else {
        await fetchFullState(true);
      }
    } finally {
      setControlBusy(false);
    }
  }

  const winners = snapshot.leaderboard.filter((entry) => entry.rank === 1);

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 space-y-5">
      {/* Top Room Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Exit
          </Link>
          <div>
            <h1 className="text-lg font-extrabold text-white leading-tight">
              {snapshot.game.title}
            </h1>
            <p className="text-xs text-slate-400">
              {snapshot.rounds.find((r) => r.id === snapshot.game.activeRoundId)?.title ?? "Round"}
              {" · "}Code: <span className="font-mono text-amber-300">{snapshot.game.joinCode}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              currentPollMode === "high"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-slate-700 bg-slate-900 text-slate-400"
            }`}
          >
            <Radio className="h-3 w-3" />
            {currentPollMode === "high" ? "High-Poll Sync" : "Low-Poll"}
          </span>

          {isGM && snapshot.game.status === "in_progress" && currentPhase === "board" && (
            <>
              {snapshot.rounds.length > 1 && (
                <select
                  value={snapshot.game.activeRoundId ?? ""}
                  onChange={(e) => sendControl({ action: "start_round", roundId: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {snapshot.rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      Switch to {r.title}
                    </option>
                  ))}
                </select>
              )}
              {snapshot.game.finalRoundEnabled && (
                <button
                  type="button"
                  disabled={controlBusy}
                  onClick={startFinalRound}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400/20 border border-amber-400/40 px-3.5 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-400/30 transition cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Launch Final Round
                </button>
              )}
            </>
          )}

          {isGM &&
            (snapshot.game.status === "in_progress" ||
              snapshot.game.status === "final_round") && (
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => sendControl({ action: "complete_game" })}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Complete Game
              </button>
            )}
        </div>
      </div>

      {controlError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {controlError}
        </div>
      )}

      {/* Main Content + Live Leaderboard Sidebar */}
      <div className="grid gap-6 lg:grid-cols-[1fr_310px] items-start">
        <div className="min-w-0 space-y-6">
          {/* DRAFT / LOBBY */}
          {(snapshot.game.status === "draft" || snapshot.game.status === "lobby") && (
            <LobbyPanel
              snapshot={snapshot}
              onControl={sendControl}
              onRefresh={() => fetchFullState(true)}
            />
          )}

          {/* IN PROGRESS */}
          {snapshot.game.status === "in_progress" && (
            <>
              {/* PREPARING QUESTION (HIGH-POLL BARRIER) */}
              {currentPhase === "preparing_question" && (
                <div className="rounded-2xl border border-amber-400/40 bg-blue-950/70 p-10 text-center space-y-4 shadow-2xl">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/20 text-amber-300 animate-pulse">
                    <Radio className="h-6 w-6" />
                  </div>
                  <h2 className="text-xl font-extrabold text-white">
                    Syncing All Players Before Question Reveal...
                  </h2>
                  <p className="text-sm text-slate-300">
                    High-poll ready: {aqs?.syncStatus.highPollReadyCount ?? 0} /{" "}
                    {aqs?.syncStatus.connectedCount ?? 0} connected players
                  </p>
                  {isGM && (
                    <button
                      type="button"
                      disabled={controlBusy}
                      onClick={() => sendControl({ action: "reveal_now" })}
                      className="rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
                    >
                      Reveal Immediately
                    </button>
                  )}
                </div>
              )}

              {/* BOARD PHASE */}
              {currentPhase === "board" && (
                <div className="space-y-4">
                  {snapshot.board.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
                      This round has no categories yet.{" "}
                      {isGM && (
                        <Link
                          href={`/games/${snapshot.game.id}/edit`}
                          className="text-amber-300 underline"
                        >
                          Edit the board
                        </Link>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto pb-2">
                      <div
                        className="grid gap-2.5 min-w-[640px]"
                        style={{
                          gridTemplateColumns: `repeat(${snapshot.board.length}, minmax(0, 1fr))`,
                        }}
                      >
                        {/* Category Headers */}
                        {snapshot.board.map((cat) => (
                          <div
                            key={cat.id}
                            className="flex min-h-[76px] items-center justify-center rounded-xl border-2 border-blue-800/80 bg-blue-950 px-3 py-3 text-center shadow-md"
                          >
                            <span className="text-xs sm:text-sm font-black uppercase tracking-wide text-white leading-snug">
                              {cat.name}
                            </span>
                          </div>
                        ))}

                        {/* Point Rows 100 - 500 */}
                        {POINT_TIERS.map((tier) =>
                          snapshot.board.map((cat) => {
                            const q = cat.questions.find((item) => item.pointValue === tier);
                            if (!q) {
                              return (
                                <div
                                  key={`${cat.id}-${tier}`}
                                  className="h-20 rounded-xl border border-slate-900 bg-slate-950/50"
                                />
                              );
                            }
                            const isAvailable = q.status === "available";
                            const isAnswered = q.status === "answered";
                            return (
                              <button
                                key={q.id}
                                type="button"
                                disabled={!isGM || !isAvailable || controlBusy}
                                onClick={() =>
                                  sendControl({ action: "select_question", questionId: q.id })
                                }
                                className={`relative flex h-20 items-center justify-center rounded-xl border-2 font-black text-2xl sm:text-3xl tracking-tight transition ${
                                  isAvailable
                                    ? isGM
                                      ? "border-blue-700 bg-blue-900/80 text-amber-300 hover:bg-blue-800 hover:scale-[1.02] cursor-pointer shadow-lg"
                                      : "border-blue-800/80 bg-blue-900/75 text-amber-300"
                                    : isAnswered
                                      ? "border-blue-800/40 bg-blue-950/45 text-amber-300/40"
                                      : "border-slate-900 bg-slate-950/60 text-slate-700"
                                }`}
                              >
                                {isAvailable ? (
                                  tier
                                ) : isAnswered ? (
                                  <span className="line-through decoration-2 decoration-amber-300/60">
                                    {tier}
                                  </span>
                                ) : (
                                  ""
                                )}
                                {((isGM && isAvailable) || isAnswered) && q.resolvedDoublePoints && (
                                  <span
                                    className={`absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                      isAnswered
                                        ? "bg-amber-400/10 text-amber-300/40 line-through"
                                        : "bg-amber-400/20 text-amber-300"
                                    }`}
                                    title={
                                      isAnswered
                                        ? "Double-point question (answered)"
                                        : "Double-point question (hidden from players)"
                                    }
                                  >
                                    2x
                                  </span>
                                )}
                              </button>
                            );
                          }),
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ACTIVE QUESTION STAGE */}
              {(currentPhase === "revealed_delay" ||
                currentPhase === "buzz_open" ||
                currentPhase === "player_answering" ||
                currentPhase === "awaiting_gm_reopen") &&
                aqs?.question && (
                  <div className="rounded-2xl border-2 border-blue-700/70 bg-gradient-to-b from-blue-950 via-slate-900 to-slate-950 p-6 sm:p-8 space-y-6 shadow-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="rounded-lg bg-blue-900/80 border border-blue-700 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                          {aqs.question.categoryName}
                        </span>
                        <span className="rounded-lg bg-amber-400 px-3 py-1 text-sm font-black text-slate-950">
                          {aqs.question.isDoublePoints
                            ? `${aqs.question.pointValue * 2} PTS (2x!)`
                            : `${aqs.question.pointValue} PTS`}
                        </span>
                        {aqs.question.isDoublePoints && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-400/50 px-3 py-1 text-xs font-extrabold uppercase text-amber-300 animate-pulse">
                            <Sparkles className="h-3.5 w-3.5" />
                            Double Points!
                          </span>
                        )}
                      </div>

                      {currentPhase === "revealed_delay" && buzzDelayRemainingMs > 0 && (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-1.5 font-mono text-sm font-bold text-slate-300">
                          <Clock className="h-4 w-4 text-amber-400" />
                          Bell opens in {(buzzDelayRemainingMs / 1000).toFixed(1)}s
                        </div>
                      )}

                      {currentPhase === "player_answering" && (
                        <div
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 font-mono text-base font-black ${
                            answerRemainingMs <= 0
                              ? "border-rose-500 bg-rose-500/20 text-rose-300"
                              : "border-amber-400 bg-amber-400/15 text-amber-300"
                          }`}
                        >
                          <Clock className="h-4 w-4" />
                          {answerRemainingMs <= 0
                            ? "TIME'S UP!"
                            : `${Math.ceil(answerRemainingMs / 1000)}s left`}
                        </div>
                      )}
                    </div>

                    {/* Question Prompt */}
                    <div className="py-6 text-center">
                      <p className="text-2xl sm:text-3xl font-extrabold text-white leading-snug">
                        {aqs.question.prompt}
                      </p>
                    </div>

                    {/* GM Reference Answer */}
                    {isGM && aqs.question.answer && (
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 block mb-1">
                          Game Master Reference Answer
                        </span>
                        <p className="text-lg font-bold text-emerald-200">{aqs.question.answer}</p>
                      </div>
                    )}

                    {/* Active Buzzer Banner */}
                    {currentPhase === "player_answering" && aqs.activeBuzzer && (
                      <div className="rounded-2xl border-2 border-amber-400 bg-amber-400/15 p-5 text-center">
                        <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                          Now Answering
                        </p>
                        <p className="mt-1 text-2xl font-black text-white">
                          {aqs.activeBuzzer.name}
                        </p>
                        {answerRemainingMs <= 0 && (
                          <p className="mt-1 text-xs font-bold text-rose-300">
                            Answer timer expired — Game Master may reopen the bell or rule.
                          </p>
                        )}
                      </div>
                    )}

                    {currentPhase === "awaiting_gm_reopen" && (
                      <div className="rounded-xl border border-slate-700 bg-slate-900/90 p-4 text-center text-sm text-slate-300">
                        Waiting for Game Master to reopen the bell (no delay) or close the question.
                      </div>
                    )}

                    {/* Player Buzzer Button */}
                    {!isGM && (
                      <div className="flex flex-col items-center gap-3 pt-2">
                        <button
                          type="button"
                          disabled={!canPlayerBuzz || buzzing}
                          onClick={handleBuzz}
                          className={`w-full max-w-md inline-flex items-center justify-center gap-3 rounded-2xl px-8 py-6 text-xl font-black uppercase tracking-wider transition shadow-xl ${
                            canPlayerBuzz
                              ? "bg-amber-400 hover:bg-amber-300 active:scale-[0.98] text-slate-950 shadow-amber-500/30 cursor-pointer"
                              : "bg-slate-800 text-slate-500 cursor-not-allowed"
                          }`}
                        >
                          <Bell className={`h-7 w-7 ${canPlayerBuzz ? "animate-bounce" : ""}`} />
                          {isLockedOut
                            ? "Already Attempted"
                            : currentPhase === "player_answering"
                              ? aqs.activeBuzzer?.userId === snapshot.viewerUserId
                                ? "You Have the Floor!"
                                : `${aqs.activeBuzzer?.name ?? "Player"} Answering`
                              : currentPhase === "revealed_delay" && buzzDelayRemainingMs > 0
                                ? `Wait ${(buzzDelayRemainingMs / 1000).toFixed(1)}s...`
                                : canPlayerBuzz
                                  ? "RING BELL (Space)"
                                  : "Bell Locked"}
                        </button>
                        {buzzMessage && (
                          <p className="text-xs font-semibold text-amber-300">{buzzMessage}</p>
                        )}
                      </div>
                    )}

                    {/* GM Control Bar */}
                    {isGM && (
                      <div className="flex flex-wrap items-center justify-center gap-3 border-t border-slate-800 pt-5">
                        {currentPhase === "player_answering" && (
                          <>
                            <button
                              type="button"
                              disabled={controlBusy}
                              onClick={() => sendControl({ action: "judge_correct" })}
                              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-extrabold text-slate-950 hover:bg-emerald-400 transition cursor-pointer"
                            >
                              <CheckCircle2 className="h-5 w-5" />
                              Correct (+
                              {aqs.question.isDoublePoints
                                ? aqs.question.pointValue * 2
                                : aqs.question.pointValue}
                              )
                            </button>
                            <button
                              type="button"
                              disabled={controlBusy}
                              onClick={() => sendControl({ action: "judge_incorrect" })}
                              className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-5 py-3 text-sm font-extrabold text-white hover:bg-rose-400 transition cursor-pointer"
                            >
                              <XCircle className="h-5 w-5" />
                              Incorrect
                              {snapshot.game.wrongAnswerPenalty
                                ? ` (-${
                                    aqs.question.isDoublePoints
                                      ? aqs.question.pointValue * 2
                                      : aqs.question.pointValue
                                  })`
                                : " (0)"}
                            </button>
                          </>
                        )}

                        {(currentPhase === "awaiting_gm_reopen" ||
                          (currentPhase === "player_answering" && answerRemainingMs <= 0)) && (
                          <button
                            type="button"
                            disabled={controlBusy}
                            onClick={() => sendControl({ action: "reopen_buzz" })}
                            className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
                          >
                            <RotateCcw className="h-4 w-4" />
                            Re-open Bell (No Delay)
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={controlBusy}
                          onClick={() => sendControl({ action: "close_question" })}
                          className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-xs font-bold text-slate-200 hover:bg-slate-700 transition cursor-pointer"
                        >
                          Close Question &amp; Return to Board
                        </button>
                      </div>
                    )}
                  </div>
                )}
            </>
          )}

          {/* FINAL BETTING ROUND (STRICTLY LOW-POLL) */}
          {snapshot.game.status === "final_round" && (
            <FinalRoundPanel
              snapshot={snapshot}
              nowMs={nowMs}
              onRefresh={() => fetchFullState(true)}
            />
          )}

          {/* COMPLETED / WINNER PODIUM */}
          {snapshot.game.status === "completed" && (
            <div className="rounded-2xl border border-amber-400/40 bg-gradient-to-b from-amber-400/15 via-slate-900 to-slate-950 p-8 text-center space-y-6 shadow-2xl">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-400 text-slate-950 shadow-xl shadow-amber-500/30">
                <Crown className="h-9 w-9" />
              </div>
              <div>
                <p className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
                  Game Complete
                </p>
                <h2 className="mt-2 text-3xl font-black text-white">
                  {winners.length > 0
                    ? winners.length === 1
                      ? `${winners[0].name} Wins!`
                      : `Tie: ${winners.map((w) => w.name).join(" & ")}!`
                    : "Final Results"}
                </h2>
                {winners[0] && (
                  <p className="mt-1 font-mono text-xl font-extrabold text-amber-300">
                    {winners[0].score} points
                  </p>
                )}
              </div>

              {snapshot.finalRound?.phase === "completed" && (
                <div className="mx-auto max-w-xl rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-left space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Final Round Reveal — {snapshot.finalRound.categoryName}
                  </p>
                  <p className="text-sm text-white">{snapshot.finalRound.prompt}</p>
                  {snapshot.finalRound.answer && (
                    <p className="text-xs text-emerald-300">
                      Correct Answer: {snapshot.finalRound.answer}
                    </p>
                  )}
                  <div className="divide-y divide-slate-800 pt-2">
                    {snapshot.finalRound.submissions.map((sub) => (
                      <div key={sub.userId} className="flex items-center justify-between py-2 text-xs">
                        <div>
                          <span className="font-bold text-white">{sub.name}</span>
                          <span className="ml-2 text-slate-400">
                            &ldquo;{sub.answerText || "No answer"}&rdquo;
                          </span>
                        </div>
                        <span
                          className={`font-mono font-bold ${
                            sub.isCorrect ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {sub.isCorrect ? `+${sub.wager}` : `-${sub.wager}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {isGM && snapshot.rounds.length > 0 && (
                <div className="mx-auto max-w-xl rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-left space-y-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-sky-300">
                      Replay a Round
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Starts a brand-new game from scratch with all questions reset, while keeping
                      this game&apos;s leaderboard intact for historical reference.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {snapshot.rounds.length > 1 && (
                      <select
                        value={replayRoundId}
                        onChange={(e) => setReplayRoundId(e.target.value)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                      >
                        {snapshot.rounds.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title}
                          </option>
                        ))}
                        <option value="all">All Rounds</option>
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={controlBusy}
                      onClick={() =>
                        handleReplayRound(
                          snapshot.rounds.length > 1 && replayRoundId !== "all"
                            ? replayRoundId
                            : undefined,
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Replay Round (New Game)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Always-Visible Live Leaderboard Sidebar */}
        <LeaderboardPanel snapshot={snapshot} onRefresh={() => fetchFullState(true)} />
      </div>
    </div>
  );
}
