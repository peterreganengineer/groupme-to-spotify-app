import { db, getSettings } from "./db";

const ACCOUNTS = process.env.SPOTIFY_ACCOUNTS_BASE ?? "https://accounts.spotify.com";
const API = process.env.SPOTIFY_API_BASE ?? "https://api.spotify.com/v1";

export const SCOPES = [
  "playlist-modify-public",
  "playlist-modify-private",
  "playlist-read-private",
  "user-read-private",
].join(" ");

function clientCreds() {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) throw new Error("SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET must be set");
  return { id, secret };
}

export function redirectUri(origin: string) {
  return `${process.env.APP_URL?.replace(/\/$/, "") ?? origin}/api/auth/callback`;
}

export function authorizeUrl(origin: string, state: string) {
  const url = new URL(ACCOUNTS + "/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientCreds().id,
    scope: SCOPES,
    redirect_uri: redirectUri(origin),
    state,
  }).toString();
  return url.toString();
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
};

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const { id, secret } = clientCreds();
  const res = await fetch(ACCOUNTS + "/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
    },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Spotify token request failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export function exchangeCode(code: string, origin: string) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) });
}

export async function saveTokens(t: TokenResponse) {
  const s = await db();
  const expires = new Date(Date.now() + (t.expires_in - 60) * 1000);
  await s`update settings set
    access_token = ${t.access_token},
    access_token_expires_at = ${expires},
    refresh_token = coalesce(${t.refresh_token ?? null}, refresh_token)
    where id = 1`;
}

declare global {
  var __tokenRefresh: Promise<string> | undefined;
}

async function accessToken(): Promise<string> {
  const settings = await getSettings();
  if (
    settings.access_token &&
    settings.access_token_expires_at &&
    settings.access_token_expires_at.getTime() > Date.now()
  ) {
    return settings.access_token;
  }
  if (!settings.refresh_token) throw new Error("Spotify is not connected. Sign in again.");
  // Share one refresh between concurrent callers.
  const refreshToken = settings.refresh_token;
  globalThis.__tokenRefresh ??= tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken })
    .then(async (t) => {
      await saveTokens(t);
      return t.access_token;
    })
    .finally(() => {
      globalThis.__tokenRefresh = undefined;
    });
  return globalThis.__tokenRefresh;
}

export class SpotifyError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the Spotify Web API, retrying on rate limits. Pass `token` to skip the stored token. */
export async function spotify<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  const token = init.token ?? (await accessToken());
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + path, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    // Retry rate limits, and Spotify's occasional 5xx errors on reads (a retried
    // write could add tracks twice).
    const readError = res.status >= 500 && (init.method ?? "GET") === "GET";
    if ((res.status === 429 || readError) && attempt < 3) {
      const wait = res.status === 429 ? Number(res.headers.get("retry-after") ?? "2") : attempt + 1;
      await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
      continue;
    }
    if (!res.ok) {
      throw new SpotifyError(res.status, `Spotify ${init.method ?? "GET"} ${path}: ${res.status} ${await res.text()}`);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

export type SpotifyUser = { id: string; display_name: string | null; images?: { url: string }[] };

export function getMe(token?: string) {
  return spotify<SpotifyUser>("/me", { token });
}

type SpotifyTrack = {
  id: string;
  name: string;
  duration_ms: number;
  artists: { name: string }[];
  album: { name: string; images: { url: string; width: number }[] };
};

/**
 * Fetches and caches full track details, for IDs with none or only a name (from fillTrackNames).
 * Uses the single-track endpoint, which Development Mode apps can still call.
 */
export async function cacheTrackDetails(ids: string[], budgetMs = 20000) {
  const s = await db();
  if (!ids.length) return;
  const known = await s<{ track_id: string }[]>`select track_id from tracks
    where track_id = any(${ids}) and (artists is not null or unavailable)`;
  const knownSet = new Set(known.map((k) => k.track_id));
  const missing = ids.filter((id) => !knownSet.has(id));
  const deadline = Date.now() + budgetMs;

  const queue = [...missing];
  async function worker() {
    while (queue.length && Date.now() < deadline) {
      const id = queue.shift()!;
      try {
        const t = await spotify<SpotifyTrack>(`/tracks/${id}`);
        const image = [...(t.album.images ?? [])].sort((a, b) => a.width - b.width).find((i) => i.width >= 64);
        await s`insert into tracks (track_id, name, artists, album, image_url, duration_ms)
          values (${id}, ${t.name}, ${t.artists.map((a) => a.name).join(", ")}, ${t.album.name},
                  ${image?.url ?? t.album.images?.[0]?.url ?? null}, ${t.duration_ms})
          on conflict (track_id) do update set name = excluded.name, artists = excluded.artists, album = excluded.album,
            image_url = excluded.image_url, duration_ms = excluded.duration_ms`;
      } catch (err) {
        if (err instanceof SpotifyError && (err.status === 404 || err.status === 400)) {
          await s`insert into tracks (track_id, unavailable) values (${id}, true)
            on conflict (track_id) do update set unavailable = true`;
        } else {
          console.error("track lookup failed", id, err);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
}

type Playlist = { id: string; name: string; public?: boolean | null; external_urls: { spotify: string } };

/** Creates a playlist for the signed-in user (new /me endpoint, legacy fallback). */
export async function createPlaylist(name: string, isPublic: boolean, description: string) {
  const body = { name, public: isPublic, description };
  try {
    return await spotify<Playlist>("/me/playlists", { method: "POST", body });
  } catch (err) {
    if (!(err instanceof SpotifyError) || ![404, 405].includes(err.status)) throw err;
    const me = await getMe();
    return spotify<Playlist>(`/users/${encodeURIComponent(me.id)}/playlists`, { method: "POST", body });
  }
}

/**
 * The playlist as listed in the owner's library, or null if it's gone. Deleting
 * a playlist in Spotify only unfollows it (GET /playlists/{id} keeps working),
 * so check the owner's own list instead.
 */
export async function findOwnPlaylist(id: string) {
  for (let offset = 0; offset < 2000; offset += 50) {
    const page = await spotify<{ items: ({ id: string; public?: boolean | null } | null)[]; next: string | null }>(
      `/me/playlists?limit=50&offset=${offset}`,
    );
    const found = page.items.find((p) => p?.id === id);
    if (found) return { id: found.id, public: typeof found.public === "boolean" ? found.public : null };
    if (!page.next) return null;
  }
  return null;
}

/**
 * Adds tracks in batches of 100. `onAdded` runs after each successful add, so
 * callers can record progress even if a later batch fails.
 */
export async function addTracks(playlistId: string, trackIds: string[], onAdded: (ids: string[]) => Promise<void>) {
  let added = 0;
  for (let i = 0; i < trackIds.length; i += 100) {
    const batch = trackIds.slice(i, i + 100);
    try {
      await addBatch(playlistId, batch);
      await onAdded(batch);
      added += batch.length;
    } catch (err) {
      if (!(err instanceof SpotifyError) || err.status !== 400) throw err;
      // One bad ID rejects the whole batch, so retry one at a time.
      for (const id of batch) {
        try {
          await addBatch(playlistId, [id]);
          await onAdded([id]);
          added++;
        } catch (e) {
          if (!(e instanceof SpotifyError) || e.status !== 400) throw e;
        }
      }
    }
  }
  return added;
}

async function addBatch(playlistId: string, ids: string[]) {
  const body = { uris: ids.map((id) => `spotify:track:${id}`) };
  try {
    await spotify(`/playlists/${playlistId}/items`, { method: "POST", body });
  } catch (err) {
    if (!(err instanceof SpotifyError) || ![404, 405].includes(err.status)) throw err;
    await spotify(`/playlists/${playlistId}/tracks`, { method: "POST", body });
  }
}
