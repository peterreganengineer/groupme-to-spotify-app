const TRACK_RE =
  /(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/|embed\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/gi;
const SHORT_RE = /https?:\/\/(?:spotify\.link|spotify\.app\.link)\/[A-Za-z0-9]+/gi;

/** Spotify track IDs in a message, in order, without duplicates. */
export function extractTrackIds(text: string | null | undefined): string[] {
  if (!text) return [];
  const ids = [...text.matchAll(TRACK_RE)].map((m) => m[1]);
  return [...new Set(ids)];
}

/** spotify.link short URLs, which need a redirect lookup to find the track. */
export function extractShortLinks(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...new Set(text.match(SHORT_RE) ?? [])];
}

const TARGET_RE =
  /(?:open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?|spotify:)(track|album|playlist|artist|episode|show)[/:]([A-Za-z0-9]{22})/i;

function spotifyTarget(text: string) {
  const m = TARGET_RE.exec(text);
  return m ? { type: m[1].toLowerCase(), id: m[2] } : null;
}

/** Follow a spotify.link redirect and return the track ID it points to, if any. */
export async function resolveShortLink(url: string): Promise<string | null> {
  try {
    let current = url;
    const signal = AbortSignal.timeout(5000); // for the whole lookup, not each hop
    for (let hop = 0; hop < 4; hop++) {
      const res = await fetch(current, { redirect: "manual", signal });
      const location = res.headers.get("location");
      if (location) {
        const target = spotifyTarget(location);
        if (target) return target.type === "track" ? target.id : null; // albums, playlists etc. aren't songs
        current = new URL(location, current).toString();
        continue;
      }
      // Some short links answer 200 with an HTML page holding the target URL.
      // Its first Spotify link is the target; a track inside an album page isn't.
      const target = spotifyTarget(await res.text());
      return target?.type === "track" ? target.id : null;
    }
  } catch {
    // Unresolvable links are skipped.
  }
  return null;
}
