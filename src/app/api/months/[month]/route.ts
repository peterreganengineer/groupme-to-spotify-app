import { NextResponse, type NextRequest } from "next/server";
import { getSettings } from "@/lib/db";
import { monthSongs } from "@/lib/playlists";
import { ownerOnly } from "@/lib/session";
import { cacheTrackDetails } from "@/lib/spotify";

export const maxDuration = 60;

export const GET = ownerOnly(async (_req: NextRequest, ctx: RouteContext<"/api/months/[month]">) => {
  const { month } = await ctx.params;
  const settings = await getSettings();
  let songs = await monthSongs(settings, month);
  const missing = songs.filter((x) => x.name === null && !x.unavailable).map((x) => x.track_id);
  if (missing.length) {
    await cacheTrackDetails(missing);
    songs = await monthSongs(settings, month);
  }
  return NextResponse.json({ month, songs });
});
