import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/db";
import { appInvitations, users } from "@/src/db/schema";
import { getApiUser } from "@/src/lib/dal";
import { generateToken, newId, normalizeEmail } from "@/src/lib/ids";

const createInviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(["player", "game_master"]).default("player"),
  expiresInDays: z.number().int().min(1).max(90).default(14),
});

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "game_master") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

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

  return NextResponse.json({ invitations, users: allUsers });
}

export async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "game_master") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid invitation payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const email = normalizeEmail(parsed.data.email);
  const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000);
  const token = generateToken();

  const [created] = await db
    .insert(appInvitations)
    .values({
      id: newId(),
      email,
      role: parsed.data.role,
      token,
      invitedByUserId: user.id,
      expiresAt,
    })
    .returning();

  return NextResponse.json({
    invitation: created,
    invitePath: `/invite/${created.token}`,
  });
}

export async function DELETE(request: Request) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "game_master") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing invitation id" }, { status: 400 });
  }

  await db.delete(appInvitations).where(eq(appInvitations.id, id));
  return NextResponse.json({ deleted: true });
}
