import { db, getSettings } from "./db";
import { SpotifyError, spotify } from "./spotify";

const MONTH_NAMES = [
  ["jan", "january"],
  ["feb", "february"],
  ["mar", "march"],
  ["apr", "april"],
  ["may"],
  ["jun", "june"],
  ["jul", "july"],
  ["aug", "august"],
  ["sep", "sept", "september"],
  ["oct", "october"],
  ["nov", "november"],
  ["dec", "december"],
];
const MONTH_WORD = new Map(MONTH_NAMES.flatMap((names, i) => names.map((n) => [n, i + 1] as const)));
const pad = (n: number) => String(n).padStart(2, "0");
const fullYear = (y: string) => (y.length === 2 ? 2000 + +y : +y);

/**
 * Guesses which month a playlist belongs to from its name, e.g.
 * "ShedSpread-Nov-2026", "November 2025", "Sept '24", "2025-03", "03/25".
 * Returns "YYYY-MM" or null.
 */
export function guessMonth(name: string): string | null {
  const text = name.toLowerCase();

  // A month word next to a year: "nov-2026", "november 2025", "sept '24", "2025 march".
  const word = [...MONTH_WORD.keys()].sort((a, b) => b.length - a.length).join("|");
  const wordFirst = new RegExp(`(?:^|[^a-z])(${word})(?![a-z])[\\s\\-_.,/']*(\\d{4}|\\d{2})(?!\\d)`);
  const yearFirst = new RegExp(`(?<!\\d)(\\d{4})[\\s\\-_.,/']*(${word})(?![a-z])`);
  // "Nov 15, 2025": skip the day so it isn't read as a two-digit year.
  const withDay = new RegExp(
    `(?:^|[^a-z])(${word})(?![a-z])[\\s\\-_.,/']*\\d{1,2}(?:st|nd|rd|th)?[\\s\\-_.,/']+(\\d{4})(?!\\d)`,
  );
  let m = withDay.exec(text);
  if (m) return `${m[2]}-${pad(MONTH_WORD.get(m[1])!)}`;
  m = wordFirst.exec(text);
  if (m) return `${fullYear(m[2])}-${pad(MONTH_WORD.get(m[1])!)}`;
  m = yearFirst.exec(text);
  if (m) return `${m[1]}-${pad(MONTH_WORD.get(m[2])!)}`;

  // Numbers: "2025-03", "03/2025", "03-25".
  m = /(?<!\d)(20\d{2})[-_./](0?[1-9]|1[0-2])(?!\d)/.exec(text);
  if (m) return `${m[1]}-${pad(+m[2])}`;
  m = /(?<!\d)(0?[1-9]|1[0-2])[-_./](20\d{2}|\d{2})(?!\d)/.exec(text);
  if (m) return `${fullYear(m[2])}-${pad(+m[1])}`;
  return null;
}

type ApiPlaylist = {
  id: string;
  name: string;
  owner: { id: string };
  public?: boolean | null;
  external_urls?: { spotify?: string };
  images?: { url: string; width: number | null }[] | null;
  tracks?: { total: number };
  items?: { total: number };
};

export type MyPlaylist = {
  id: string;
  name: string;
  url: string | null;
  image: string | null;
  total: number;
  guess: string | null;
};

/** Playlists the signed-in user owns (not ones they only follow). */
export async function listMyPlaylists(): Promise<MyPlaylist[]> {
  const { owner_spotify_id: me } = await getSettings();
  const out: MyPlaylist[] = [];
  for (let offset = 0; offset < 2000; offset += 50) {
    const page = await spotify<{ items: (ApiPlaylist | null)[]; next: string | null }>(
      `/me/playlists?limit=50&offset=${offset}`,
    );
    for (const p of page.items) {
      if (!p || p.owner?.id !== me) continue;
      const images = [...(p.images ?? [])].sort((a, b) => (a.width ?? 999) - (b.width ?? 999));
      out.push({
        id: p.id,
        name: p.name,
        url: p.external_urls?.spotify ?? null,
        image: images[0]?.url ?? null,
        total: p.items?.total ?? p.tracks?.total ?? 0,
        guess: guessMonth(p.name),
      });
    }
    if (!page.next) break;
  }
  return out;
}

type PlaylistItem = { item?: { id?: string | null; type?: string } | null; track?: { id?: string | null; type?: string } | null };

/** Track IDs currently in a playlist (episodes and local files skipped). */
async function playlistTrackIds(playlistId: string): Promise<string[]> {
  const ids: string[] = [];
  let useLegacy = false;
  for (let offset = 0; offset < 10000; offset += 50) {
    const query = `?limit=50&offset=${offset}`;
    let page: { items: PlaylistItem[]; next: string | null };
    try {
      page = await spotify(`/playlists/${playlistId}/${useLegacy ? "tracks" : "items"}${query}`);
    } catch (err) {
      if (useLegacy || !(err instanceof SpotifyError) || ![404, 405].includes(err.status)) throw err;
      useLegacy = true;
      page = await spotify(`/playlists/${playlistId}/tracks${query}`);
    }
    for (const entry of page.items) {
      const t = entry.item ?? entry.track;
      if (t?.id && (t.type ?? "track") === "track") ids.push(t.id);
    }
    if (!page.next) break;
  }
  return [...new Set(ids)];
}

export type LinkResult = { month: string; name: string; inPlaylist: number; missing: number };

/**
 * Makes an existing Spotify playlist the playlist for a month. Songs already in
 * it are recorded as added, so later updates only add what's missing. Nothing
 * on Spotify changes.
 */
export async function linkPlaylist(month: string, playlistId: string): Promise<LinkResult> {
  const s = await db();
  const pl = await spotify<ApiPlaylist>(`/playlists/${encodeURIComponent(playlistId)}?fields=id,name,owner(id),public,external_urls`);
  const { owner_spotify_id: me, timezone } = await getSettings();
  if (pl.owner?.id !== me) throw new Error(`"${pl.name}" belongs to another Spotify account.`);
  const trackIds = await playlistTrackIds(pl.id);

  await s.begin(async (t) => {
    // A playlist belongs to one month, and a month has one playlist.
    await t`delete from playlists where month = ${month} or spotify_playlist_id = ${pl.id}`;
    await t`insert into playlists (month, spotify_playlist_id, url, name, public)
      values (${month}, ${pl.id}, ${pl.external_urls?.spotify ?? null}, ${pl.name}, ${pl.public ?? null})`;
    if (trackIds.length) {
      await t`insert into playlist_tracks ${t(trackIds.map((track_id) => ({ month, track_id })))} on conflict do nothing`;
    }
  });

  const [{ songs, missing }] = await s<{ songs: number; missing: number }[]>`
    select count(distinct track_id)::int as songs,
           count(distinct track_id) filter (
             where track_id not in (select track_id from playlist_tracks where month = ${month})
           )::int as missing
    from posts where to_char(created_at at time zone ${timezone}, 'YYYY-MM') = ${month}`;
  return { month, name: pl.name, inPlaylist: songs - missing, missing };
}

/** Forgets a month's playlist link. The playlist stays on Spotify. */
export async function unlinkPlaylist(month: string) {
  const s = await db();
  await s`delete from playlists where month = ${month}`;
}
