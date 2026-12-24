import { db } from "./db";

const OEMBED = process.env.SPOTIFY_OEMBED_URL ?? "https://open.spotify.com/oembed";

export type TrackName = { track_id: string; name: string | null; image_url: string | null };

/**
 * Fills in names and album art from Spotify's public oEmbed endpoint. It needs no
 * token, so it doesn't use the app's Web API quota and is safe for page visitors
 * to trigger. It has no artist names; cacheTrackDetails adds those later.
 *
 * Stops at the first rate limit (`limited`), leaving the rest for the next call.
 * About 190 quick requests trigger one, while 5 a second runs indefinitely, so
 * long background runs should set `steady`.
 */
export async function fillTrackNames(
  ids: string[],
  { budgetMs, steady = false }: { budgetMs: number; steady?: boolean },
): Promise<{ filled: TrackName[]; limited: boolean }> {
  const s = await db();
  const deadline = Date.now() + budgetMs;
  const queue = [...ids];
  const filled: TrackName[] = [];
  let limited = false;

  async function worker() {
    while (queue.length && !limited && Date.now() < deadline) {
      const id = queue.shift()!;
      const started = Date.now();
      try {
        const res = await fetch(`${OEMBED}?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (res.status === 429) {
          limited = true;
          return;
        }
        if (res.ok) {
          const body = (await res.json()) as { title?: string; thumbnail_url?: string };
          filled.push({ track_id: id, name: body.title || null, image_url: body.thumbnail_url ?? null });
        } else if (res.status === 404 || res.status === 400) {
          // Save an empty row so a missing track isn't looked up on every visit.
          filled.push({ track_id: id, name: null, image_url: null });
        }
      } catch (err) {
        console.error("track name lookup failed", id, err);
      }
      if (steady) await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - started))));
    }
  }
  await Promise.all(Array.from({ length: steady ? 5 : 8 }, worker));

  if (filled.length) await s`insert into tracks ${s(filled, "track_id", "name", "image_url")} on conflict (track_id) do nothing`;
  return { filled, limited };
}

/** Shared songs that were never looked up, newest first. */
export async function unnamedTracks(limit: number): Promise<{ ids: string[]; total: number }> {
  const s = await db();
  const rows = await s<{ track_id: string; total: number }[]>`
    select p.track_id, count(*) over ()::int as total
    from posts p left join tracks t on t.track_id = p.track_id
    where t.track_id is null
    group by p.track_id order by max(p.created_at) desc limit ${limit}`;
  return { ids: rows.map((r) => r.track_id), total: rows[0]?.total ?? 0 };
}
