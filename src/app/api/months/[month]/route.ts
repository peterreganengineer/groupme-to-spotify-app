import { after, NextResponse, type NextRequest } from "next/server";
import { getSettings } from "@/lib/db";
import { monthSongs } from "@/lib/playlists";
import { ownerOnly } from "@/lib/session";
import { cacheTrackDetails } from "@/lib/spotify";
import { fillTrackNames } from "@/lib/trackNames";

export const maxDuration = 60;

export const GET = ownerOnly(async (_req: NextRequest, ctx: RouteContext<"/api/months/[month]">) => {
  const { month } = await ctx.params;
  const settings = await getSettings();
  let songs = await monthSongs(settings, month);
  const unnamed = songs.filter((x) => !x.looked_up).map((x) => x.track_id);
  if (unnamed.length) {
    await fillTrackNames(unnamed, { budgetMs: 5000 });
    songs = await monthSongs(settings, month);
  }
  // Artists need the slower, rate-limited Web API, so they load after the response
  // and show the next time the month is opened.
  const partial = songs.filter((x) => x.artists === null && !x.unavailable).map((x) => x.track_id);
  if (partial.length) after(() => cacheTrackDetails(partial, 15000));
  return NextResponse.json({ month, songs });
});
