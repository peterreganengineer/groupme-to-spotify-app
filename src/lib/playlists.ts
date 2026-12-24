import { db, getSettings, type Settings } from "./db";
import { MONTHS } from "./months";
import { addTracks, createPlaylist, findOwnPlaylist } from "./spotify";

/** "2026-11" → { year: 2026, month: 11 } */
export function parseMonth(key: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m || +m[2] < 1 || +m[2] > 12) throw new Error(`Bad month: ${key}`);
  return { year: +m[1], month: +m[2] };
}

export function playlistName(template: string, monthKey: string, groupName: string | null) {
  const { year, month } = parseMonth(monthKey);
  return template
    .replaceAll("{month}", MONTHS[month - 1])
    .replaceAll("{mon}", MONTHS[month - 1].slice(0, 3))
    .replaceAll("{mm}", String(month).padStart(2, "0"))
    .replaceAll("{year}", String(year))
    .replaceAll("{yy}", String(year).slice(2))
    .replaceAll("{group}", groupName ?? "GroupMe")
    .trim()
    .slice(0, 100);
}

export function isMonth(key: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
}

/** Current month key in the configured timezone, offset by `delta` months. */
export function monthKeyNow(timezone: string, delta = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit" })
    .formatToParts(new Date());
  let year = +parts.find((p) => p.type === "year")!.value;
  let month = +parts.find((p) => p.type === "month")!.value + delta;
  while (month < 1) { month += 12; year--; }
  while (month > 12) { month -= 12; year++; }
  return `${year}-${String(month).padStart(2, "0")}`;
}

export type MonthSummary = {
  month: string;
  songs: number;
  posts: number;
  contributors: number;
  playlist: {
    id: string;
    url: string | null;
    name: string | null;
    /** Public on Spotify; null if not known yet (linked before this was tracked). */
    public: boolean | null;
    synced: number;
    updated_at: string;
  } | null;
};

export async function listMonths(settings: Settings): Promise<MonthSummary[]> {
  const s = await db();
  const tz = settings.timezone;
  const rows = await s<
    { month: string; songs: number; posts: number; contributors: number; pid: string | null; url: string | null; name: string | null; public: boolean | null; synced: number; updated_at: Date | null }[]
  >`
    with d as materialized (
      select to_char(created_at at time zone ${tz}, 'YYYY-MM') as month, track_id, user_id from posts
    ),
    m as (
      select month,
             count(distinct track_id)::int as songs,
             count(*)::int as posts,
             count(distinct user_id)::int as contributors
      from d group by 1
    ),
    -- Only songs shared that month count: a linked playlist may hold others too.
    y as (
      select pt.month, count(*)::int as synced
      from playlist_tracks pt join (select distinct month, track_id from d) x using (month, track_id)
      group by 1
    )
    select m.*, p.spotify_playlist_id as pid, p.url, p.name, p.public, p.updated_at,
           coalesce(y.synced, 0) as synced
    from m left join playlists p on p.month = m.month left join y on y.month = m.month
    order by m.month desc`;
  return rows.map((r) => ({
    month: r.month,
    songs: r.songs,
    posts: r.posts,
    contributors: r.contributors,
    playlist: r.pid
      ? { id: r.pid, url: r.url, name: r.name, public: r.public, synced: r.synced, updated_at: r.updated_at!.toISOString() }
      : null,
  }));
}

export type MonthSong = {
  track_id: string;
  name: string | null;
  artists: string | null;
  album: string | null;
  image_url: string | null;
  duration_ms: number | null;
  unavailable: boolean;
  /** Whether a name lookup was tried. If so and `name` is null, Spotify has no name for it. */
  looked_up: boolean;
  first_posted_at: string;
  times_posted: number;
  reactions: number;
  posted_by: { name: string; avatar: string | null }[];
  in_playlist: boolean;
};

/** Unique tracks for a month, oldest post first. */
export async function monthSongs(settings: Settings, month: string): Promise<MonthSong[]> {
  parseMonth(month);
  const s = await db();
  const rows = await s<(Omit<MonthSong, "first_posted_at"> & { first_posted_at: Date })[]>`
    with p as (
      select * from posts
      where to_char(created_at at time zone ${settings.timezone}, 'YYYY-MM') = ${month}
    )
    select p.track_id,
           min(p.created_at) as first_posted_at,
           count(*)::int as times_posted,
           sum(p.reaction_count)::int as reactions,
           (select json_agg(distinct jsonb_build_object('name', q.sender_name, 'avatar', q.sender_avatar))
              from p q where q.track_id = p.track_id) as posted_by,
           t.name, t.artists, t.album, t.image_url, t.duration_ms, coalesce(t.unavailable, false) as unavailable,
           t.track_id is not null as looked_up,
           exists (select 1 from playlist_tracks pt where pt.month = ${month} and pt.track_id = p.track_id) as in_playlist
    from p left join tracks t on t.track_id = p.track_id
    group by p.track_id, t.track_id
    order by first_posted_at asc`;
  return rows.map((r) => ({ ...r, first_posted_at: r.first_posted_at.toISOString() }));
}

export type BuildResult = { month: string; url: string | null; name: string; created: boolean; added: number; total: number };

/**
 * Creates the month's playlist if needed, then adds any songs not yet added.
 * Songs removed from the playlist by hand are not re-added.
 */
export async function buildPlaylist(month: string): Promise<BuildResult> {
  parseMonth(month);
  const s = await db();
  // Hold a per-month lock so the daily job and a click can't both create a playlist.
  return s.begin(async (t) => {
    const [{ locked }] = await t<{ locked: boolean }[]>`
      select pg_try_advisory_xact_lock(hashtext(${"build:" + month})) as locked`;
    if (!locked) throw new Error(`${playlistName("{month} {year}", month, null)} is already being updated. Try again in a minute.`);
    return buildLocked(month);
  });
}

async function buildLocked(month: string): Promise<BuildResult> {
  const settings = await getSettings();
  const s = await db();
  const songs = (await monthSongs(settings, month)).filter((x) => !x.unavailable);
  const name = playlistName(settings.name_template, month, settings.group_name);

  type Row = { spotify_playlist_id: string; url: string | null; name: string | null };
  let [existing]: (Row | undefined)[] = await s<Row[]>`
    select spotify_playlist_id, url, name from playlists where month = ${month}`;
  let created = false;

  if (existing) {
    const found = await findOwnPlaylist(existing.spotify_playlist_id);
    if (!found) {
      await s`delete from playlists where month = ${month}`;
      existing = undefined;
    } else if (found.public !== null) {
      // Keep the share page's public/private note current.
      await s`update playlists set public = ${found.public} where month = ${month}`;
    }
  }

  if (!existing) {
    if (!songs.length) throw new Error("No songs were shared that month.");
    const pl = await createPlaylist(
      name,
      settings.playlist_public,
      `Every Spotify track shared in ${settings.group_name ?? "the group chat"} during ${playlistName("{month} {year}", month, null)}.`,
    );
    await s`insert into playlists (month, spotify_playlist_id, url, name, public)
      values (${month}, ${pl.id}, ${pl.external_urls?.spotify ?? null}, ${pl.name}, ${pl.public ?? settings.playlist_public})`;
    existing = { spotify_playlist_id: pl.id, url: pl.external_urls?.spotify ?? null, name: pl.name };
    created = true;
  }

  const toAdd = songs.filter((x) => !x.in_playlist).map((x) => x.track_id);
  const added = await addTracks(existing.spotify_playlist_id, toAdd, async (ids) => {
    await s`insert into playlist_tracks ${s(ids.map((track_id) => ({ month, track_id })))} on conflict do nothing`;
  });
  await s`update playlists set updated_at = now() where month = ${month}`;

  return { month, url: existing.url, name: existing.name ?? name, created, added, total: songs.length };
}
