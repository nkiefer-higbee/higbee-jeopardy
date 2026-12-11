"use client";

import { useState } from "react";
import { History, RotateCcw, Trophy, SlidersHorizontal } from "lucide-react";
import type { LiveGameSnapshot } from "./types";

interface LeaderboardPanelProps {
  snapshot: LiveGameSnapshot;
  onRefresh: () => Promise<void>;
}

export function LeaderboardPanel({ snapshot, onRefresh }: LeaderboardPanelProps) {
  const isGM = snapshot.viewerRole === "game_master";
  const [showCorrections, setShowCorrections] = useState(false);
  const [adjustUserId, setAdjustUserId] = useState(snapshot.leaderboard[0]?.userId ?? "");
  const [adjustDelta, setAdjustDelta] = useState<number>(100);
  const [adjustNote, setAdjustNote] = useState("");
  const [busy, setBusy] = useState(false);

  const connectedSet = new Set(
    snapshot.participants.filter((p) => p.connected).map((p) => p.userId),
  );

  async function postCorrection(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await fetch(`/api/games/${snapshot.game.id}/score-events/correct`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleManualAdjust(e: React.FormEvent) {
    e.preventDefault();
    const targetId = adjustUserId || snapshot.leaderboard[0]?.userId;
    if (!targetId || !adjustNote.trim()) return;
    await postCorrection({
      action: "manual_adjustment",
      userId: targetId,
      delta: adjustDelta,
      note: adjustNote.trim(),
    });
    setAdjustNote("");
  }

  return (
    <aside className="rounded-2xl border border-slate-800 bg-slate-900/85 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-amber-300 flex items-center gap-2">
          <Trophy className="h-4 w-4" />
          Leaderboard
        </h2>
        {isGM && (
          <button
            type="button"
            onClick={() => setShowCorrections((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 transition cursor-pointer"
          >
            <SlidersHorizontal className="h-3 w-3" />
            {showCorrections ? "Hide Tools" : "Self-Correct"}
          </button>
        )}
      </div>

      {snapshot.leaderboard.length === 0 ? (
        <p className="text-xs text-slate-500">No players joined yet.</p>
      ) : (
        <div className="space-y-2">
          {snapshot.leaderboard.map((entry) => {
            const isSelf = entry.userId === snapshot.viewerUserId;
            const isBuzzer = snapshot.activeQuestionState?.activeBuzzer?.userId === entry.userId;
            return (
              <div
                key={entry.userId}
                className={`flex items-center justify-between rounded-xl border px-3 py-2.5 transition ${
                  isBuzzer
                    ? "border-amber-400 bg-amber-400/15"
                    : isSelf
                      ? "border-sky-500/40 bg-sky-500/10"
                      : "border-slate-800 bg-slate-950/60"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                      entry.rank === 1
                        ? "bg-amber-400 text-slate-950"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          connectedSet.has(entry.userId) ? "bg-emerald-400" : "bg-slate-600"
                        }`}
                      />
                      <span className="truncate text-sm font-semibold text-white">
                        {entry.name}
                      </span>
                    </div>
                  </div>
                </div>
                <span
                  className={`ml-2 shrink-0 font-mono text-sm font-extrabold ${
                    entry.score < 0 ? "text-rose-400" : "text-amber-300"
                  }`}
                >
                  {entry.score}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* GM Self-Correction & Audit History */}
      {isGM && showCorrections && (
        <div className="border-t border-slate-800 pt-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-amber-400" />
              GM Score Corrections
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                postCorrection({ action: "undo_last_ruling", reopenQuestionOnBoard: false })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 border border-rose-500/30 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Undo Last
            </button>
          </div>

          {snapshot.leaderboard.length > 0 && (
            <form onSubmit={handleManualAdjust} className="space-y-2 rounded-xl bg-slate-950 p-3">
              <p className="text-[11px] font-semibold text-slate-400">Manual Adjustment</p>
              <div className="flex gap-2">
                <select
                  value={adjustUserId || snapshot.leaderboard[0]?.userId}
                  onChange={(e) => setAdjustUserId(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
                >
                  {snapshot.leaderboard.map((p) => (
                    <option key={p.userId} value={p.userId}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(Number(e.target.value))}
                  className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs font-mono text-white"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Reason for adjustment..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                >
                  Apply
                </button>
              </div>
            </form>
          )}

          <div className="max-h-56 overflow-y-auto space-y-1.5">
            {snapshot.scoreHistory.map((ev) => (
              <div
                key={ev.id}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                  ev.reverted
                    ? "border-slate-800/60 bg-slate-950/30 opacity-50 line-through"
                    : "border-slate-800 bg-slate-950/80"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">
                    {ev.playerName}{" "}
                    <span className={ev.delta >= 0 ? "text-emerald-400" : "text-rose-400"}>
                      ({ev.delta >= 0 ? `+${ev.delta}` : ev.delta})
                    </span>
                  </p>
                  <p className="truncate text-[11px] text-slate-500">{ev.note ?? ev.reason}</p>
                </div>
                {!ev.reverted && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      postCorrection({
                        action: "revert_event",
                        eventId: ev.id,
                        reopenQuestionOnBoard: ev.reason === "correct",
                      })
                    }
                    className="shrink-0 rounded border border-slate-700 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                    title="Revert this score event"
                  >
                    Revert
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
