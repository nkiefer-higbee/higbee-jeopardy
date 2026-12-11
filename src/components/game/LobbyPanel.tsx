"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Check, Copy, Pencil, Play, Trash2, UserPlus, Users } from "lucide-react";
import type { LiveGameSnapshot } from "./types";

interface LobbyPanelProps {
  snapshot: LiveGameSnapshot;
  onControl: (payload: Record<string, unknown>) => Promise<void>;
  onRefresh: () => Promise<void>;
}

interface AvailableUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export function LobbyPanel({ snapshot, onControl, onRefresh }: LobbyPanelProps) {
  const isGM = snapshot.viewerRole === "game_master";
  const [availableUsers, setAvailableUsers] = useState<AvailableUser[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [createdInviteLink, setCreatedInviteLink] = useState<string | null>(null);
  const [copiedJoin, setCopiedJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selectedRoundId, setSelectedRoundId] = useState<string>(
    snapshot.game.activeRoundId ?? snapshot.rounds[0]?.id ?? "",
  );

  const loadAvailableUsers = useCallback(async () => {
    if (!isGM) return;
    const res = await fetch(`/api/games/${snapshot.game.id}/participants`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setAvailableUsers(data.availableUsers ?? []);
    }
  }, [isGM, snapshot.game.id]);

  useEffect(() => {
    if (!isGM) return;
    let cancelled = false;
    fetch(`/api/games/${snapshot.game.id}/participants`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setAvailableUsers(data.availableUsers ?? []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isGM, snapshot.game.id, snapshot.participants.length]);

  async function copyJoinLink() {
    const url = `${window.location.origin}/games/${snapshot.game.id}/join`;
    await navigator.clipboard.writeText(url);
    setCopiedJoin(true);
    setTimeout(() => setCopiedJoin(false), 2000);
  }

  async function inviteExistingUser(userId: string) {
    setBusy(true);
    await fetch(`/api/games/${snapshot.game.id}/participants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    await Promise.all([loadAvailableUsers(), onRefresh()]);
    setBusy(false);
  }

  async function inviteByEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusy(true);
    setCreatedInviteLink(null);
    const res = await fetch(`/api/games/${snapshot.game.id}/participants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail.trim() }),
    });
    const data = await res.json();
    if (res.ok && data.invitePath) {
      setCreatedInviteLink(`${window.location.origin}${data.invitePath}`);
    }
    setInviteEmail("");
    await Promise.all([loadAvailableUsers(), onRefresh()]);
    setBusy(false);
  }

  async function removeParticipant(userId: string) {
    setBusy(true);
    await fetch(
      `/api/games/${snapshot.game.id}/participants?userId=${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
    await Promise.all([loadAvailableUsers(), onRefresh()]);
    setBusy(false);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/85 p-6 space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center rounded-full bg-sky-500/15 border border-sky-500/30 px-3 py-1 text-xs font-semibold text-sky-300 mb-2">
              {snapshot.game.status === "draft" ? "Draft Setup" : "Game Lobby"}
            </span>
            <h2 className="text-2xl font-extrabold text-white">{snapshot.game.title}</h2>
            <p className="mt-1 text-sm text-slate-400">
              {isGM
                ? "Invite your team members and start Round 1 when everyone is ready."
                : "Waiting for the Game Master to start the first round."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-center">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Join Code</div>
              <div className="font-mono text-lg font-black tracking-widest text-amber-300">
                {snapshot.game.joinCode}
              </div>
            </div>
            <button
              type="button"
              onClick={copyJoinLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 transition cursor-pointer"
            >
              {copiedJoin ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" />
                  Copied Join Link
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copy Join Link
                </>
              )}
            </button>
          </div>
        </div>

        {isGM && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-5">
            {snapshot.game.status === "draft" && (
              <button
                type="button"
                onClick={() => onControl({ action: "open_lobby" })}
                className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25 transition cursor-pointer"
              >
                Open Lobby
              </button>
            )}

            <select
              value={selectedRoundId}
              onChange={(e) => setSelectedRoundId(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs font-semibold text-white"
            >
              {snapshot.rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!selectedRoundId}
              onClick={() => onControl({ action: "start_round", roundId: selectedRoundId })}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-amber-300 shadow-lg shadow-amber-500/20 disabled:opacity-50 transition cursor-pointer"
            >
              <Play className="h-4 w-4" />
              Start Game Round
            </button>

            <Link
              href={`/games/${snapshot.game.id}/edit`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Board
            </Link>
          </div>
        )}
      </div>

      {/* Players List + GM Invite Panel */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Users className="h-4 w-4 text-amber-400" />
            Players ({snapshot.participants.length})
          </h3>
          {snapshot.participants.length === 0 ? (
            <p className="text-sm text-slate-500">No players invited yet.</p>
          ) : (
            <div className="divide-y divide-slate-800">
              {snapshot.participants.map((p) => (
                <div key={p.userId} className="flex items-center justify-between py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        p.connected ? "bg-emerald-400" : "bg-slate-600"
                      }`}
                    />
                    <div>
                      <p className="text-sm font-semibold text-white">{p.name}</p>
                      <p className="text-xs text-slate-500">{p.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                      {p.connected ? "Connected" : p.status}
                    </span>
                    {isGM && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeParticipant(p.userId)}
                        className="rounded p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        title="Remove player"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {isGM && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-amber-400" />
              Invite Team Members
            </h3>

            <form onSubmit={inviteByEmail} className="flex gap-2">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@company.com"
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
              >
                Invite
              </button>
            </form>

            {createdInviteLink && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200 space-y-1.5">
                <p className="font-semibold">
                  User isn&apos;t signed up yet — share this Microsoft 365 invite link:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded bg-slate-950 px-2 py-1 text-[11px] text-amber-300">
                    {createdInviteLink}
                  </code>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(createdInviteLink)}
                    className="rounded bg-emerald-500/20 px-2 py-1 font-semibold hover:bg-emerald-500/30 cursor-pointer"
                  >
                    Copy
                  </button>
                </div>
              </div>
            )}

            {availableUsers.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Registered Team Members
                </p>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
                  {availableUsers.map((u) => (
                    <div key={u.id} className="flex items-center justify-between px-3 py-2">
                      <div>
                        <p className="text-xs font-semibold text-white">{u.name}</p>
                        <p className="text-[11px] text-slate-500">{u.email}</p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => inviteExistingUser(u.id)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-slate-700 cursor-pointer"
                      >
                        Add to Game
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
