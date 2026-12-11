import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import { appInvitations, gameParticipants, games, users } from "@/src/db/schema";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import { generateToken, newId, normalizeEmail } from "@/src/lib/ids";

const inviteParticipantSchema = z.union([
  z.object({ userId: z.string().min(1) }),
  z.object({ email: z.string().email() }),
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || (!access.isGameMaster && !access.participant)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const participants = await db
    .select({
      id: gameParticipants.id,
      userId: gameParticipants.userId,
      status: gameParticipants.status,
      pollMode: gameParticipants.pollMode,
      lastSeenAt: gameParticipants.lastSeenAt,
      joinedAt: gameParticipants.joinedAt,
      name: users.name,
      email: users.email,
    })
    .from(gameParticipants)
    .innerJoin(users, eq(gameParticipants.userId, users.id))
    .where(eq(gameParticipants.gameId, gameId));

  let availableUsers: Array<{ id: string; name: string; email: string; role: string }> = [];
  if (access.isGameMaster) {
    const allUsers = await db
      .select({ id: users.id, name: users.name, email: users.email, role: users.role })
      .from(users);
    const participantIds = new Set(participants.map((p) => p.userId));
    availableUsers = allUsers.filter(
      (u) => u.id !== access.game!.gameMasterId && !participantIds.has(u.id),
    );
  }

  return NextResponse.json({ participants, availableUsers });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || !access.isGameMaster) {
    return NextResponse.json({ error: "Only the Game Master can invite players" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = inviteParticipantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid invite request" }, { status: 400 });
  }

  let targetUserId: string | null = null;
  if ("userId" in parsed.data) {
    targetUserId = parsed.data.userId;
  } else {
    const email = normalizeEmail(parsed.data.email);
    const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingUser[0]) {
      targetUserId = existingUser[0].id;
    } else {
      const token = generateToken();
      const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      const [invitation] = await db
        .insert(appInvitations)
        .values({
          id: newId(),
          email,
          role: "player",
          token,
          gameId,
          invitedByUserId: user.id,
          expiresAt,
        })
        .returning();

      return NextResponse.json({
        status: "app_invitation_created",
        invitation,
        invitePath: `/invite/${invitation.token}`,
      });
    }
  }

  if (targetUserId === access.game.gameMasterId) {
    return NextResponse.json({ error: "Game Master cannot be added as a player" }, { status: 400 });
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(gameParticipants)
      .values({
        id: newId(),
        gameId,
        userId: targetUserId!,
        status: "invited",
      })
      .onConflictDoNothing();

    await tx
      .update(games)
      .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
      .where(eq(games.id, gameId));
  });

  return NextResponse.json({ status: "participant_invited" });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || !access.isGameMaster) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const participantUserId = searchParams.get("userId");
  if (!participantUserId) {
    return NextResponse.json({ error: "Missing userId" }, { status: 400 });
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .delete(gameParticipants)
      .where(
        and(eq(gameParticipants.gameId, gameId), eq(gameParticipants.userId, participantUserId)),
      );

    await tx
      .update(games)
      .set({ stateVersion: sql`${games.stateVersion} + 1`, updatedAt: now })
      .where(eq(games.id, gameId));
  });

  return NextResponse.json({ removed: true });
}
