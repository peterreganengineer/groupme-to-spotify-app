/* eslint-disable @next/next/no-img-element -- remote avatars and album art from many hosts */
"use client";

// Presentational pieces shared by the owner's dashboard and the public share page.

import { useMemo } from "react";
import type { MonthSong } from "@/lib/playlists";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5 ${className}`}>{children}</div>;
}

export function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <p className="text-3xl font-semibold tabular-nums tracking-tight">{value.toLocaleString()}</p>
      <p className="mt-1 text-sm text-zinc-400">{label}</p>
    </Card>
  );
}

export function Avatar({
  src,
  name,
  size,
  rounded = "rounded-full",
}: {
  src: string | null;
  name: string;
  size: number;
  rounded?: string;
}) {
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  return src ? (
    <img src={src} alt="" width={size} height={size} className={`${rounded} shrink-0 object-cover`} style={{ width: size, height: size }} />
  ) : (
    <span
      className={`${rounded} inline-flex shrink-0 items-center justify-center font-semibold text-black/70`}
      style={{ width: size, height: size, background: `hsl(${hue} 60% 65%)`, fontSize: size * 0.4 }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Chips for who shared songs this month, most songs first. */
export function Posters({ songs }: { songs: MonthSong[] }) {
  const posters = useMemo(() => {
    const counts = new Map<string, { name: string; avatar: string | null; n: number }>();
    for (const s of songs)
      for (const p of s.posted_by) {
        const c = counts.get(p.name) ?? { ...p, n: 0 };
        c.n++;
        counts.set(p.name, c);
      }
    return [...counts.values()].sort((a, b) => b.n - a.n);
  }, [songs]);
  if (!posters.length) return null;
  return (
    <div className="flex items-center gap-2 overflow-x-auto border-b border-white/[0.07] px-5 py-3 text-xs text-zinc-400">
      {posters.slice(0, 8).map((p) => (
        <span key={p.name} className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/5 py-1 pl-1 pr-2.5">
          <Avatar src={p.avatar} name={p.name} size={20} />
          {p.name.split(" ")[0]} <span className="text-zinc-500">{p.n}</span>
        </span>
      ))}
    </div>
  );
}

/** A month's songs. `showInPlaylist` adds the owner's "in playlist" marker. */
export function SongList({
  songs,
  showInPlaylist = false,
  timeZone,
}: {
  songs: MonthSong[];
  showInPlaylist?: boolean;
  /** Set when rendered on the server, so server and browser format dates alike. */
  timeZone?: string;
}) {
  return (
    <ol className="scrollbar-thin max-h-[620px] divide-y divide-white/[0.05] overflow-y-auto">
      {songs.map((s, i) => (
        <li key={s.track_id} className={`flex items-center gap-3 px-5 py-2.5 ${s.unavailable ? "opacity-40" : ""}`}>
          <span className="w-6 text-right text-xs tabular-nums text-zinc-500">{i + 1}</span>
          {s.image_url ? (
            <img src={s.image_url} alt="" className="h-11 w-11 shrink-0 rounded bg-white/5 object-cover" onError={(e) => (e.currentTarget.style.opacity = "0")} />
          ) : (
            <span className="h-11 w-11 shrink-0 rounded bg-white/5" />
          )}
          <div className="min-w-0 flex-1">
            <a
              href={`https://open.spotify.com/track/${s.track_id}`}
              target="_blank"
              rel="noreferrer"
              className="block truncate font-medium hover:underline"
            >
              {s.unavailable ? "Unavailable track" : (s.name ?? "Spotify track")}
            </a>
            <p className="truncate text-sm text-zinc-400">{s.artists ?? " "}</p>
          </div>
          <div className="hidden items-center sm:flex" title={s.posted_by.map((p) => p.name).join(", ")}>
            {s.posted_by.slice(0, 3).map((p, j) => (
              <span key={j} className={j ? "-ml-2" : ""}>
                <Avatar src={p.avatar} name={p.name} size={24} />
              </span>
            ))}
          </div>
          <span className="hidden w-16 text-right text-xs text-zinc-500 md:block">
            {new Date(s.first_posted_at).toLocaleDateString(timeZone ? "en-US" : undefined, { month: "short", day: "numeric", timeZone })}
          </span>
          <span className="w-10 text-right text-xs tabular-nums text-zinc-400" title="Likes on the message">
            {s.reactions > 0 ? `♥ ${s.reactions}` : ""}
          </span>
          {showInPlaylist && (
            <span
              className={`w-4 text-center text-xs ${s.in_playlist ? "text-accent" : "text-zinc-600"}`}
              title={s.in_playlist ? "In playlist" : "Not in playlist yet"}
            >
              {s.in_playlist ? "✓" : "·"}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
