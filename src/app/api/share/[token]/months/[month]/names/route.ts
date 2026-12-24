import { NextResponse, type NextRequest } from "next/server";
import { isMonth, monthSongs } from "@/lib/playlists";
import { settingsForShareToken } from "@/lib/share";
import { fillTrackNames } from "@/lib/trackNames";

export const maxDuration = 30;

/**
 * Looks up names for a few of the month's songs that don't have one yet. Only
 * songs already in the database are looked up, and never with the owner's token.
 */
export async function POST(_req: NextRequest, ctx: RouteContext<"/api/share/[token]/months/[month]/names">) {
  const { token, month } = await ctx.params;
  const settings = await settingsForShareToken(token);
  if (!settings || !isMonth(month)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const missing = (await monthSongs(settings, month)).filter((x) => !x.looked_up).map((x) => x.track_id);
  const { filled, limited } = await fillTrackNames(missing.slice(0, 40), { budgetMs: 8000 });
  return NextResponse.json({ filled, remaining: missing.length - filled.length, limited });
}
