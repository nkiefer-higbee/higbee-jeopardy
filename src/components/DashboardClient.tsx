"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Play, Pencil, KeyRound, Trophy, Clock, CheckCircle2, RotateCcw } from "lucide-react";
import type { GameStatus, UserRole } from "@/src/db/schema";

export interface DashboardGame {
  id: string;
  title: string;
  joinCode: string;
  status: GameStatus;
  buzzDelaySeconds: number;
  answerTimeSeconds: number;
  finalRoundEnabled: boolean;
  createdAt: string;
}

interface DashboardClientProps {
  userRole: UserRole;
  ownedGames: DashboardGame[];
  joinedGames: DashboardGame[];
}

const STATUS_BADGE: Record<GameStatus, string> = {
  draft: "bg-slate-800 text-slate-300 border-slate-700",
  lobby: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  in_progress: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  final_round: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  completed: "bg-purple-500/15 text-purple-300 border-purple-500/30",
};

export function DashboardClient({
  userRole,
  ownedGames: initialOwned,
  joinedGames,
}: DashboardClientProps) {
  const router = useRouter();
  const [ownedGames, setOwnedGames] = useState(initialOwned);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [buzzDelaySeconds, setBuzzDelaySeconds] = useState(3);
  const [answerTimeSeconds, setAnswerTimeSeconds] = useState(15);
  const [wrongAnswerPenalty, setWrongAnswerPenalty] = useState(true);
  const [finalRoundEnabled, setFinalRoundEnabled] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [busyGameId, setBusyGameId] = useState<string | null>(null);

  async function handleCompleteGame(gameId: string) {
    setBusyGameId(gameId);
    try {
      const res = await fetch(`/api/games/${gameId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete_game" }),
      });
      if (res.ok) {
        setOwnedGames((prev) =>
          prev.map((g) => (g.id === gameId ? { ...g, status: "completed" } : g)),
        );
      }
    } finally {
      setBusyGameId(null);
    }
  }

  async function handleReplayGame(gameId: string) {
    setBusyGameId(gameId);
    try {
      const res = await fetch(`/api/games/${gameId}/replay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (res.ok && data.game?.id) {
        router.push(`/games/${data.game.id}/play`);
      }
    } finally {
      setBusyGameId(null);
    }
  }

  async function handleCreateGame(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          buzzDelaySeconds,
          answerTimeSeconds,
          wrongAnswerPenalty,
          finalRoundEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error ?? "Failed to create game");
        setCreating(false);
        return;
      }
      setOwnedGames((prev) => [data.game, ...prev]);
      router.push(`/games/${data.game.id}/edit`);
    } catch {
      setCreateError("Network error while creating game.");
      setCreating(false);
    }
  }

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setJoinError(null);
    try {
      const res = await fetch("/api/games/join-by-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinCode: joinCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setJoinError(data.error ?? "Invalid game code");
        setJoining(false);
        return;
      }
      router.push(`/games/${data.gameId}/play`);
    } catch {
      setJoinError("Network error joining game.");
      setJoining(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Game Dashboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            {userRole === "game_master"
              ? "Create and manage quiz shows, invite players, and host live rounds."
              : "Join an invited game or enter a game code from your Game Master."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <form onSubmit={handleJoinByCode} className="flex items-center gap-2">
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Join code"
                maxLength={10}
                className="w-36 rounded-xl border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm font-mono uppercase text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={joining || !joinCode.trim()}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 transition cursor-pointer"
            >
              {joining ? "Joining..." : "Join"}
            </button>
          </form>

          {userRole === "game_master" && (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-300 shadow-lg shadow-amber-500/15 transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              New Game
            </button>
          )}
        </div>
      </div>

      {joinError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {joinError}
        </div>
      )}

      {showCreate && userRole === "game_master" && (
        <form
          onSubmit={handleCreateGame}
          className="rounded-2xl border border-amber-400/30 bg-slate-900/90 p-6 shadow-xl space-y-5"
        >
          <h2 className="text-lg font-bold text-white">Create New Quiz Show</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Game Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Friday All-Hands Trivia"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Bell Delay (sec)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={buzzDelaySeconds}
                onChange={(e) => setBuzzDelaySeconds(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Answer Timer (sec)
              </label>
              <input
                type="number"
                min={3}
                max={120}
                value={answerTimeSeconds}
                onChange={(e) => setAnswerTimeSeconds(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={wrongAnswerPenalty}
                onChange={(e) => setWrongAnswerPenalty(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-amber-400"
              />
              Deduct points on incorrect answers
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={finalRoundEnabled}
                onChange={(e) => setFinalRoundEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-amber-400"
              />
              Include optional Final Betting Round
            </label>
          </div>

          {createError && <p className="text-sm text-rose-400">{createError}</p>}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={creating}
              className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-60 transition cursor-pointer"
            >
              {creating ? "Creating..." : "Create & Build Board"}
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {userRole === "game_master" && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-white">Your Hosted Games</h2>
          {ownedGames.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center">
              <Trophy className="mx-auto h-8 w-8 text-slate-600 mb-3" />
              <p className="text-sm font-medium text-slate-300">No games created yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Click &ldquo;New Game&rdquo; to set up categories, 100–500 point questions, and invite
                your team.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {ownedGames.map((game) => (
                <div
                  key={game.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-bold text-white leading-snug">{game.title}</h3>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${STATUS_BADGE[game.status]}`}
                      >
                        {game.status.replace("_", " ")}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span className="rounded-md bg-slate-950 px-2 py-1 font-mono text-amber-300 border border-slate-800">
                        Code: {game.joinCode}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {game.buzzDelaySeconds}s bell / {game.answerTimeSeconds}s answer
                      </span>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <Link
                      href={`/games/${game.id}/edit`}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 transition"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit Board
                    </Link>
                    <Link
                      href={`/games/${game.id}/play`}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 transition"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {game.status === "completed" ? "Results" : "Host Room"}
                    </Link>
                    {(game.status === "in_progress" || game.status === "final_round") && (
                      <button
                        type="button"
                        disabled={busyGameId === game.id}
                        onClick={() => handleCompleteGame(game.id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete Game
                      </button>
                    )}
                    {game.status === "completed" && (
                      <button
                        type="button"
                        disabled={busyGameId === game.id}
                        onClick={() => handleReplayGame(game.id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50 transition cursor-pointer"
                        title="Creates a fresh replay game while keeping this game's leaderboard intact"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Replay (New Game)
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-white">Invited Games</h2>
        {joinedGames.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
            <p className="text-sm text-slate-400">
              You haven&apos;t been invited to any games yet. Enter a join code above or wait for a
              Game Master invite.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {joinedGames.map((game) => (
              <div
                key={game.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-bold text-white">{game.title}</h3>
                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${STATUS_BADGE[game.status]}`}
                    >
                      {game.status.replace("_", " ")}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    Bell delay: {game.buzzDelaySeconds}s &middot; Answer time:{" "}
                    {game.answerTimeSeconds}s
                  </p>
                </div>
                <div className="mt-5">
                  <Link
                    href={`/games/${game.id}/join`}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 transition"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Enter Game Room
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
