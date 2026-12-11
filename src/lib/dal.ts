import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/db";
import { gameParticipants, games, users, type UserRole } from "@/src/db/schema";
import { auth } from "./auth";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: UserRole;
}

export async function getOptionalUser(): Promise<AuthenticatedUser | null> {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user?.id) {
    return null;
  }

  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      image: users.image,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  return rows[0] ?? null;
}

export async function requireUser(redirectTo = "/login"): Promise<AuthenticatedUser> {
  const user = await getOptionalUser();
  if (!user) {
    redirect(redirectTo);
  }
  return user;
}

export async function requireGameMaster(): Promise<AuthenticatedUser> {
  const user = await requireUser();
  if (user.role !== "game_master") {
    redirect("/dashboard");
  }
  return user;
}

export async function getApiUser(): Promise<AuthenticatedUser | null> {
  return getOptionalUser();
}

export async function checkGameAccess(gameId: string, userId: string) {
  const gameRows = await db.select().from(games).where(eq(games.id, gameId)).limit(1);
  const game = gameRows[0];
  if (!game) {
    return { game: null, isGameMaster: false, participant: null };
  }

  const isGameMaster = game.gameMasterId === userId;
  const participantRows = await db
    .select()
    .from(gameParticipants)
    .where(and(eq(gameParticipants.gameId, gameId), eq(gameParticipants.userId, userId)))
    .limit(1);

  return {
    game,
    isGameMaster,
    participant: participantRows[0] ?? null,
  };
}
