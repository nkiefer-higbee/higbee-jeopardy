import { NextResponse } from "next/server";
import { checkGameAccess, getApiUser } from "@/src/lib/dal";
import { attemptBuzzIn } from "@/src/lib/game-engine";

export async function POST(
  _request: Request,
  context: { params: Promise<{ gameId: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { gameId } = await context.params;
  const access = await checkGameAccess(gameId, user.id);
  if (!access.game || !access.participant) {
    return NextResponse.json({ error: "Only joined players can buzz in" }, { status: 403 });
  }

  const result = await attemptBuzzIn(gameId, user.id);
  return NextResponse.json(result, {
    status: result.won ? 200 : 409,
    headers: { "Cache-Control": "no-store" },
  });
}
