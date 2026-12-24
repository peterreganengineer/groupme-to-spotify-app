import postgres from "postgres";

const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;

declare global {
  var __sql: postgres.Sql | undefined;
  var __schemaReady: Promise<void> | undefined;
}

function createClient() {
  if (!url) throw new Error("DATABASE_URL is not set");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || url.includes("host=/");
  return postgres(url, {
    ssl: local ? false : "require",
    max: 3,
    idle_timeout: 20,
    // Pooled serverless connections (Neon, pgbouncer) don't support prepared statements.
    prepare: false,
    onnotice: () => {},
  });
}

export function sql() {
  globalThis.__sql ??= createClient();
  return globalThis.__sql;
}

const SCHEMA = `
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  owner_spotify_id text,
  owner_name text,
  owner_image text,
  refresh_token text,
  access_token text,
  access_token_expires_at timestamptz,
  group_id text,
  group_name text,
  group_image text,
  name_template text not null default '{month} {year} · {group}',
  playlist_public boolean not null default false,
  auto_enabled boolean not null default true,
  live_updates boolean not null default true,
  timezone text not null default 'America/New_York',
  newest_message_id text,
  oldest_message_id text,
  backfill_done boolean not null default false,
  messages_scanned int not null default 0,
  last_synced_at timestamptz,
  last_cron_at timestamptz,
  last_cron_result text
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists posts (
  message_id text not null,
  track_id text not null,
  user_id text,
  sender_name text,
  sender_avatar text,
  reaction_count int not null default 0,
  created_at timestamptz not null,
  primary key (message_id, track_id)
);
create index if not exists posts_created_at_idx on posts (created_at);

create table if not exists tracks (
  track_id text primary key,
  name text,
  artists text,
  album text,
  image_url text,
  duration_ms int,
  unavailable boolean not null default false,
  fetched_at timestamptz not null default now()
);

create table if not exists playlists (
  month text primary key,
  spotify_playlist_id text not null,
  url text,
  name text,
  updated_at timestamptz not null default now()
);

create table if not exists playlist_tracks (
  month text not null references playlists (month) on delete cascade,
  track_id text not null,
  added_at timestamptz not null default now(),
  primary key (month, track_id)
);

-- Read-only share page. Added after the first release, so existing databases get them here.
alter table settings add column if not exists share_enabled boolean not null default false;
alter table settings add column if not exists share_token text;
-- Whether the playlist is public on Spotify; null when not known yet.
alter table playlists add column if not exists public boolean;
`;

/** Creates tables on first use so a fresh deploy needs no migration step. */
export async function db() {
  const client = sql();
  globalThis.__schemaReady ??= client.unsafe(SCHEMA).then(() => undefined);
  try {
    await globalThis.__schemaReady;
  } catch (err) {
    globalThis.__schemaReady = undefined;
    throw err;
  }
  return client;
}

export type Settings = {
  owner_spotify_id: string | null;
  owner_name: string | null;
  owner_image: string | null;
  refresh_token: string | null;
  access_token: string | null;
  access_token_expires_at: Date | null;
  group_id: string | null;
  group_name: string | null;
  group_image: string | null;
  name_template: string;
  playlist_public: boolean;
  auto_enabled: boolean;
  live_updates: boolean;
  timezone: string;
  newest_message_id: string | null;
  oldest_message_id: string | null;
  backfill_done: boolean;
  messages_scanned: number;
  last_synced_at: Date | null;
  last_cron_at: Date | null;
  last_cron_result: string | null;
  share_enabled: boolean;
  share_token: string | null;
};

export async function getSettings(): Promise<Settings> {
  const s = await db();
  const [row] = await s<Settings[]>`select * from settings where id = 1`;
  return row;
}
