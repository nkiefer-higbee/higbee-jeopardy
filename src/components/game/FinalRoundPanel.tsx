"use client";

import { useState } from "react";
import { CheckCircle2, Clock, Sparkles, XCircle } from "lucide-react";
import type { LiveGameSnapshot } from "./types";

interface FinalRoundPanelProps {
  snapshot: LiveGameSnapshot;
  nowMs: number;
  onRefresh: () => Promise<void>;
}

export function FinalRoundPanel({ snapshot, nowMs, onRefresh }: FinalRoundPanelProps) {
  const fr = snapshot.finalRound;
  const isGM = snapshot.viewerRole === "game_master";

  const myScore =
    snapshot.leaderboard.find((l) => l.userId === snapshot.viewerUserId)?.score ?? 0;
  const maxWager = Math.max(0, myScore);
  const mySubmission = fr?.submissions.find((s) => s.userId === snapshot.viewerUserId);

  const [wager, setWager] = useState<number>(mySubmission?.wager ?? 0);
  const [answerText, setAnswerText] = useState<string>(mySubmission?.answerText ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!fr) return null;

  const remainingAnswerSec = fr.answerExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(fr.answerExpiresAt) - nowMs) / 1000))
    : null;

  async function postFinal(payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/games/${snapshot.game.id}/final`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Action failed");
      } else {
        await onRefresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-amber-400/30 bg-gradient-to-b from-blue-950/80 to-slate-900 p-6 sm:p-8 space-y-6 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-400/40 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
            Final Betting Round
          </span>
          <h2 className="mt-2 text-2xl font-black text-white">{fr.categoryName}</h2>
        </div>

        {fr.phase === "answering" && remainingAnswerSec !== null && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-slate-950 px-4 py-2 font-mono text-lg font-black text-amber-300">
            <Clock className="h-5 w-5" />
            {remainingAnswerSec}s
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* WAGER PHASE */}
      {fr.phase === "wager" && (
        <div className="space-y-5">
          {isGM ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                Players are locking in their secret wagers. ({fr.wagerCount} of{" "}
                {snapshot.participants.length} submitted)
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => postFinal({ action: "reveal_final_question" })}
                className="rounded-xl bg-amber-400 px-6 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
              >
                Reveal Final Question to Everyone
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postFinal({ action: "submit_wager", wager });
              }}
              className="max-w-md space-y-4"
            >
              <p className="text-sm text-slate-300">
                Place your wager before seeing the final clue. You can bet between{" "}
                <strong className="text-white">0</strong> and{" "}
                <strong className="text-amber-300">{maxWager}</strong> points. Winning doubles your
                bet; losing deducts your bet.
              </p>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min={0}
                  max={maxWager}
                  value={wager}
                  onChange={(e) => setWager(Number(e.target.value))}
                  className="w-36 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 font-mono text-lg font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
                >
                  {mySubmission?.wagerLocked ? "Update Wager" : "Lock In Wager"}
                </button>
              </div>
              {mySubmission?.wagerLocked && (
                <p className="text-xs font-semibold text-emerald-400">
                  Wager locked at {mySubmission.wager} pts. Waiting for Game Master to reveal the
                  question...
                </p>
              )}
            </form>
          )}
        </div>
      )}

      {/* ANSWERING PHASE */}
      {fr.phase === "answering" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-blue-700/50 bg-blue-950/60 p-6 text-center">
            <p className="text-xl sm:text-2xl font-bold text-white leading-relaxed">{fr.prompt}</p>
          </div>

          {isGM ? (
            <div className="space-y-4">
              {fr.answer && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-200">
                  <strong className="uppercase text-xs tracking-wider mr-2">Reference Answer:</strong>
                  {fr.answer}
                </div>
              )}
              <p className="text-sm text-slate-300">
                Answers submitted: {fr.answerCount} / {snapshot.participants.length}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => postFinal({ action: "begin_grading" })}
                className="rounded-xl bg-amber-400 px-6 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
              >
                Close Submissions &amp; Grade Answers
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postFinal({ action: "submit_answer", answerText });
              }}
              className="space-y-3"
            >
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Your Free-Text Answer (Wager: {mySubmission?.wager ?? 0} pts)
              </label>
              <textarea
                rows={3}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder="Type your final answer here..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-base text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-amber-400 px-6 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
                >
                  {mySubmission?.submitted ? "Update Answer" : "Submit Final Answer"}
                </button>
                {mySubmission?.submitted && (
                  <span className="text-xs font-semibold text-emerald-400">
                    Answer saved! Waiting for Game Master to grade.
                  </span>
                )}
              </div>
            </form>
          )}
        </div>
      )}

      {/* GRADING PHASE */}
      {fr.phase === "grading" && (
        <div className="space-y-5">
          <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-4">
            <p className="text-base font-bold text-white">{fr.prompt}</p>
            {isGM && fr.answer && (
              <p className="mt-2 text-sm text-emerald-300">Reference Answer: {fr.answer}</p>
            )}
          </div>

          {isGM ? (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {snapshot.participants.map((p) => {
                  const sub = fr.submissions.find((s) => s.userId === p.userId);
                  const wagerAmt = sub?.wager ?? 0;
                  return (
                    <div
                      key={p.userId}
                      className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-bold text-white">
                          {p.name}{" "}
                          <span className="ml-2 font-mono text-xs text-amber-300">
                            Wager: {wagerAmt} pts
                          </span>
                        </p>
                        <p className="mt-1 text-sm text-slate-300">
                          {sub?.answerText?.trim() ? sub.answerText : <em className="text-slate-500">No answer submitted</em>}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            postFinal({
                              action: "grade_submission",
                              userId: p.userId,
                              isCorrect: true,
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                            sub?.isCorrect === true
                              ? "bg-emerald-500 text-slate-950"
                              : "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                          }`}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Correct (+{wagerAmt})
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            postFinal({
                              action: "grade_submission",
                              userId: p.userId,
                              isCorrect: false,
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                            sub?.isCorrect === false
                              ? "bg-rose-500 text-white"
                              : "border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                          }`}
                        >
                          <XCircle className="h-4 w-4" />
                          Incorrect (-{wagerAmt})
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => postFinal({ action: "finalize_final_round" })}
                className="rounded-xl bg-amber-400 px-6 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-300 shadow-lg shadow-amber-500/20 transition cursor-pointer"
              >
                Finalize Scores &amp; Crown Winner
              </button>
            </div>
          ) : (
            <p className="text-sm text-slate-300">
              The Game Master is reviewing everyone&apos;s final answers. Stand by for the final
              results!
            </p>
          )}
        </div>
      )}
    </div>
  );
}
