import { NextResponse, type NextRequest } from "next/server";
import { db, getSettings } from "@/lib/db";
import { buildPlaylist, listMonths, monthKeyNow } from "@/lib/playlists";
import { syncMessages } from "@/lib/sync";
import { fillTrackNames, unnamedTracks } from "@/lib/trackNames";

export const maxDuration = 60;

/**
 * Daily job (see vercel.json): pulls new messages, finishes last month's
 * playlist, and keeps this month's playlist up to date if live updates are on.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  const settings = await getSettings();
  const log: string[] = [];
  if (!settings.auto_enabled) log.push("Automatic playlists are off.");
  else if (!settings.group_id || !settings.refresh_token) log.push("Not set up yet.");
  else {
    try {
      const sync = await syncMessages({ budgetMs: 20000, backfill: !settings.backfill_done });
      log.push(`Synced ${sync.scanned} messages, ${sync.newSongs} new songs.`);

      const months = new Map((await listMonths(settings)).map((m) => [m.month, m]));
      const targets = [monthKeyNow(settings.timezone, -1)];
      if (settings.live_updates) targets.push(monthKeyNow(settings.timezone));
      for (const month of targets) {
        const info = months.get(month);
        if (!info?.songs) continue;
        if (info.playlist && info.playlist.synced >= info.songs) continue;
        const r = await buildPlaylist(month);
        log.push(`${r.name}: ${r.created ? "created, " : ""}${r.added} added.`);
      }
    } catch (err) {
      console.error(err);
      log.push(`Failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Use what's left of the minute to name songs, so new ones are ready for the share page.
  try {
    const budgetMs = 50000 - (Date.now() - started);
    const { ids } = await unnamedTracks(200);
    if (ids.length && budgetMs > 0) {
      const { filled } = await fillTrackNames(ids, { budgetMs, steady: true });
      log.push(`Named ${filled.length} songs.`);
    }
  } catch (err) {
    console.error("naming songs failed", err);
  }

  const s = await db();
  const result = log.join(" ");
  await s`update settings set last_cron_at = now(), last_cron_result = ${result} where id = 1`;
  return NextResponse.json({ result });
}
