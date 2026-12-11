import { Suspense } from "react";
import { desc } from "drizzle-orm";
import { db } from "@/src/db";
import { appInvitations, users } from "@/src/db/schema";
import { requireGameMaster } from "@/src/lib/dal";
import { AppHeader } from "@/src/components/AppHeader";
import { InvitationsClient } from "@/src/components/InvitationsClient";

async function InvitationsContent() {
  const user = await requireGameMaster();

  const [invitations, allUsers] = await Promise.all([
    db.select().from(appInvitations).orderBy(desc(appInvitations.createdAt)),
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt)),
  ]);

  return (
    <>
      <AppHeader user={user} />
      <InvitationsClient
        initialInvitations={invitations.map((i) => ({
          id: i.id,
          email: i.email,
          role: i.role,
          token: i.token,
          expiresAt: i.expiresAt.toISOString(),
          acceptedAt: i.acceptedAt?.toISOString() ?? null,
          createdAt: i.createdAt.toISOString(),
        }))}
        initialUsers={allUsers.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          createdAt: u.createdAt.toISOString(),
        }))}
      />
    </>
  );
}

export default function AdminInvitationsPage() {
  return (
    <div className="min-h-screen bg-slate-950">
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
            Loading invitations...
          </div>
        }
      >
        <InvitationsContent />
      </Suspense>
    </div>
  );
}
