"use client";

import { useState } from "react";
import { Copy, Check, Trash2, UserPlus, Users, Mail } from "lucide-react";
import type { UserRole } from "@/src/db/schema";

interface InvitationRow {
  id: string;
  email: string;
  role: UserRole;
  token: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

interface InvitationsClientProps {
  initialInvitations: InvitationRow[];
  initialUsers: UserRow[];
}

export function InvitationsClient({
  initialInvitations,
  initialUsers,
}: InvitationsClientProps) {
  const [invitations, setInvitations] = useState(initialInvitations);
  const [users] = useState(initialUsers);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("player");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to create invitation");
        setSubmitting(false);
        return;
      }
      setInvitations((prev) => [data.invitation, ...prev]);
      setEmail("");
      setSubmitting(false);
    } catch {
      setError("Network error creating invitation.");
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    await fetch(`/api/admin/invitations?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setInvitations((prev) => prev.filter((inv) => inv.id !== id));
  }

  async function copyInviteLink(inv: InvitationRow) {
    const url = `${window.location.origin}/invite/${inv.token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(inv.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-8">
      <div>
        <h1 className="text-2xl font-extrabold text-white">Team Invitations</h1>
        <p className="mt-1 text-sm text-slate-400">
          Invite teammates by their Microsoft 365 email address. Share the generated invite link so
          they can sign in and join games.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4"
      >
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-amber-400" />
          Send New Invitation
        </h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="player">Player</option>
            <option value="game_master">Game Master</option>
          </select>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-60 transition cursor-pointer"
          >
            {submitting ? "Creating..." : "Create Invite"}
          </button>
        </div>
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </form>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Mail className="h-4 w-4 text-amber-400" />
          Invitations ({invitations.length})
        </h2>
        {invitations.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-800 p-6 text-center text-sm text-slate-500">
            No invitations created yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-800 rounded-2xl border border-slate-800 bg-slate-900/70">
            {invitations.map((inv) => {
              const expired = new Date(inv.expiresAt) <= new Date();
              return (
                <div
                  key={inv.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">{inv.email}</span>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        {inv.role === "game_master" ? "Game Master" : "Player"}
                      </span>
                      {inv.acceptedAt ? (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                          Accepted
                        </span>
                      ) : expired ? (
                        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                          Expired
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                          Pending
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!inv.acceptedAt && !expired && (
                      <button
                        type="button"
                        onClick={() => copyInviteLink(inv)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 transition cursor-pointer"
                      >
                        {copiedId === inv.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            Copied Link
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Invite Link
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(inv.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-slate-400 hover:border-rose-500/40 hover:text-rose-300 transition cursor-pointer"
                      title="Delete invitation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Users className="h-4 w-4 text-amber-400" />
          Registered Team Members ({users.length})
        </h2>
        <div className="divide-y divide-slate-800 rounded-2xl border border-slate-800 bg-slate-900/70">
          {users.map((u) => (
            <div key={u.id} className="flex items-center justify-between p-4">
              <div>
                <p className="text-sm font-semibold text-white">{u.name}</p>
                <p className="text-xs text-slate-400">{u.email}</p>
              </div>
              <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                {u.role === "game_master" ? "Game Master" : "Player"}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
