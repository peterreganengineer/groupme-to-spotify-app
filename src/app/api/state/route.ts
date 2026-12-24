import { after, NextResponse } from "next/server";
import { contributorStats } from "@/lib/contributors";
import { db, getSettings } from "@/lib/db";
import { listMonths, monthKeyNow } from "@/lib/playlists";
import { ownerOnly } from "@/lib/session";
import { cacheTrackDetails } from "@/lib/spotify";
import { unnamedTracks } from "@/lib/trackNames";

export const GET = ownerOnly(async () => {
  const settings = await getSettings();
  const s = await db();
  const [stats] = await s<{ posts: number; songs: number; contributors: number }[]>`
    select count(*)::int as posts, count(distinct track_id)::int as songs,
           count(distinct user_id)::int as contributors from posts`;
  const contributors = await contributorStats(settings);
  // Fill in details for the highlighted songs, so the share page can show them. Runs after the response, so it can't slow the dashboard.
  const { mostLiked, anthem } = contributors.highlights;
  const unnamed = [mostLiked, anthem].flatMap((t) => (t && !t.artists ? [t.track_id] : []));
  if (unnamed.length) after(() => cacheTrackDetails([...new Set(unnamed)], 5000));

  const { total: remaining } = await unnamedTracks(1);

  return NextResponse.json({
    owner: { id: settings.owner_spotify_id, name: settings.owner_name, image: settings.owner_image },
    group: settings.group_id ? { id: settings.group_id, name: settings.group_name, image: settings.group_image } : null,
    settings: {
      name_template: settings.name_template,
      playlist_public: settings.playlist_public,
      auto_enabled: settings.auto_enabled,
      live_updates: settings.live_updates,
      timezone: settings.timezone,
    },
    share: {
      enabled: settings.share_enabled,
      path: settings.share_token ? `/share/${settings.share_token}` : null,
    },
    sync: {
      last_synced_at: settings.last_synced_at,
      backfill_done: settings.backfill_done,
      messages_scanned: settings.messages_scanned,
      last_cron_at: settings.last_cron_at,
      last_cron_result: settings.last_cron_result,
      started: !!settings.newest_message_id,
    },
    stats,
    contributors,
    unnamed: remaining,
    currentMonth: monthKeyNow(settings.timezone),
    months: await listMonths(settings),
  });
});
