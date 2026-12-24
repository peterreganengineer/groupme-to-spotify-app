import { NextResponse, type NextRequest } from "next/server";
import { isMonth, monthSongs } from "@/lib/playlists";
import { settingsForShareToken } from "@/lib/share";

/** A month's songs for the share page. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/share/[token]/months/[month]">) {
  const { token, month } = await ctx.params;
  const settings = await settingsForShareToken(token);
  if (!settings || !isMonth(month)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ songs: await monthSongs(settings, month) });
}
