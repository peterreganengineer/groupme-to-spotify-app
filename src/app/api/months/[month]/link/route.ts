import { NextResponse, type NextRequest } from "next/server";
import { linkPlaylist, unlinkPlaylist } from "@/lib/link";
import { parseMonth } from "@/lib/playlists";
import { ownerOnly } from "@/lib/session";

export const maxDuration = 60;

/** Link an existing Spotify playlist to this month. Body: { playlist_id }. */
export const PUT = ownerOnly(async (req: NextRequest, ctx: RouteContext<"/api/months/[month]/link">) => {
  const { month } = await ctx.params;
  parseMonth(month);
  const { playlist_id } = await req.json();
  if (typeof playlist_id !== "string" || !/^[A-Za-z0-9]+$/.test(playlist_id)) {
    return NextResponse.json({ error: "playlist_id is required" }, { status: 400 });
  }
  return NextResponse.json(await linkPlaylist(month, playlist_id));
});

/** Forget this month's playlist. The playlist stays on Spotify. */
export const DELETE = ownerOnly(async (_req: NextRequest, ctx: RouteContext<"/api/months/[month]/link">) => {
  const { month } = await ctx.params;
  parseMonth(month);
  await unlinkPlaylist(month);
  return NextResponse.json({ ok: true });
});
