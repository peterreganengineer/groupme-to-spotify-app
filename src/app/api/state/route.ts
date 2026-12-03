import { NextResponse } from "next/server";
import { db, getSettings } from "@/lib/db";
import { listMonths, monthKeyNow } from "@/lib/playlists";
import { ownerOnly } from "@/lib/session";

export const GET = ownerOnly(async () => {
  const settings = await getSettings();
  const s = await db();
  const [stats] = await s<{ posts: number; songs: number; contributors: number }[]>`
    select count(*)::int as posts, count(distinct track_id)::int as songs,
           count(distinct user_id)::int as contributors from posts`;
  const top = await s<{ name: string; avatar: string | null; posts: number }[]>`
    select (array_agg(sender_name order by created_at desc))[1] as name,
           (array_agg(sender_avatar order by created_at desc))[1] as avatar,
           count(*)::int as posts
    from posts group by user_id order by posts desc limit 5`;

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
    top,
    currentMonth: monthKeyNow(settings.timezone),
    months: await listMonths(settings),
  });
});
