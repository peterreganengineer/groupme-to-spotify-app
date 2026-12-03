import { NextResponse, type NextRequest } from "next/server";
import { db, getSettings } from "@/lib/db";
import { getGroup } from "@/lib/groupme";
import { newShareToken } from "@/lib/share";
import { ownerOnly } from "@/lib/session";

export const PUT = ownerOnly(async (req: NextRequest) => {
  const body = await req.json();
  const s = await db();
  const current = await getSettings();

  if (typeof body.group_id === "string" && body.group_id !== current.group_id) {
    const group = await getGroup(body.group_id);
    if (!group) throw new Error("GroupMe group not found");
    // A different group means a fresh import; playlists already made stay on Spotify.
    await s.begin(async (t) => {
      await t`delete from posts`;
      await t`delete from playlists`;
      await t`update settings set group_id = ${group.id}, group_name = ${group.name}, group_image = ${group.image_url},
        newest_message_id = null, oldest_message_id = null, backfill_done = false, messages_scanned = 0,
        last_synced_at = null where id = 1`;
    });
  }

  if (typeof body.name_template === "string") {
    const template = body.name_template.trim().slice(0, 100);
    if (!template) throw new Error("Playlist name can't be empty");
    await s`update settings set name_template = ${template} where id = 1`;
  }
  for (const key of ["playlist_public", "auto_enabled", "live_updates"] as const) {
    if (typeof body[key] === "boolean") await s`update settings set ${s(key)} = ${body[key]} where id = 1`;
  }
  if (typeof body.timezone === "string") {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: body.timezone });
    } catch {
      throw new Error(`Unknown timezone: ${body.timezone}`);
    }
    await s`update settings set timezone = ${body.timezone} where id = 1`;
  }
  if (typeof body.share_enabled === "boolean") {
    // Turning sharing on keeps the existing link, so links already sent keep working.
    await s`update settings set share_enabled = ${body.share_enabled},
      share_token = coalesce(share_token, ${newShareToken()}) where id = 1`;
  }
  if (body.rotate_share_token === true) {
    await s`update settings set share_token = ${newShareToken()} where id = 1`;
  }
  return NextResponse.json({ ok: true });
});
