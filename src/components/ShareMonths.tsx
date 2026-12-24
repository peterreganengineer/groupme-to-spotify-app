"use client";

import { useEffect, useRef, useState } from "react";
import { monthLabel } from "@/lib/months";
import type { MonthSong } from "@/lib/playlists";
import type { TrackName } from "@/lib/trackNames";
import { Card, MonthPicker, Posters, SongList } from "./ui";

/** Only what the page shows: these props are readable by anyone with the link. */
export type ShareMonth = {
  month: string;
  songs: number;
  contributors: number;
  /** `url` is left out for private playlists. */
  playlist: { url: string | null; public: boolean | null } | null;
};

/**
 * Month list and songs for the share page. The first month comes with the page;
 * others load on their own, so switching doesn't rebuild the whole page.
 */
export function ShareMonths({
  token,
  months,
  current,
  initialMonth,
  initialSongs,
  timeZone,
}: {
  token: string;
  months: ShareMonth[];
  current: string;
  initialMonth: string;
  initialSongs: MonthSong[];
  timeZone: string;
}) {
  const [active, setActive] = useState(initialMonth);
  const [loaded, setLoaded] = useState<Record<string, MonthSong[]>>({ [initialMonth]: initialSongs });
  const [failed, setFailed] = useState<string | null>(null);
  const naming = useRef(new Set<string>());
  const songs = loaded[active];
  const summary = months.find((m) => m.month === active);
  const api = `/api/share/${encodeURIComponent(token)}/months`;

  useEffect(() => {
    if (songs) return;
    const abort = new AbortController();
    fetch(`${api}/${active}`, { signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { songs: MonthSong[] };
        setLoaded((l) => ({ ...l, [active]: body.songs }));
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(active);
      });
    return () => abort.abort();
  }, [active, api, songs]);

  // Fill in missing names a batch at a time, showing each batch as it arrives.
  const unnamed = !!songs?.some((s) => !s.looked_up);
  useEffect(() => {
    if (!unnamed || naming.current.has(active)) return;
    const running = naming.current;
    running.add(active);
    let stopped = false;
    (async () => {
      for (let stalls = 0; !stopped && stalls < 5; ) {
        const res = await fetch(`${api}/${active}/names`, { method: "POST" });
        if (!res.ok) return;
        const { filled, remaining } = (await res.json()) as { filled: TrackName[]; remaining: number };
        const byId = new Map(filled.map((f) => [f.track_id, f]));
        setLoaded((l) => ({
          ...l,
          [active]: l[active].map((s) => (byId.has(s.track_id) ? { ...s, ...byId.get(s.track_id), looked_up: true } : s)),
        }));
        if (!remaining) return;
        stalls = filled.length ? 0 : stalls + 1;
        // An empty batch means Spotify asked for a break.
        if (!filled.length) await new Promise((r) => setTimeout(r, 5000));
      }
    })()
      .catch(() => {})
      .finally(() => running.delete(active));
    return () => {
      stopped = true;
      running.delete(active);
    };
  }, [active, api, unnamed]);

  function select(month: string) {
    setActive(month);
    setFailed(null);
    window.history.replaceState(null, "", `?month=${month}`);
  }

  return (
    <section className="mt-6 grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-6">
      <MonthPicker months={months} active={active} onSelect={select} />
      <Card padding="p-2" className="hidden lg:block">
        <ul className="scrollbar-thin max-h-[720px] overflow-y-auto">
          {months.map((m) => (
            <li key={m.month}>
              <button
                onClick={() => select(m.month)}
                aria-current={active === m.month}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                  active === m.month ? "bg-white/10" : "hover:bg-white/5"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {monthLabel(m.month)}
                    {m.month === current && (
                      <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                        Now
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {m.songs} songs · {m.contributors} {m.contributors === 1 ? "person" : "people"}
                  </p>
                </div>
                {m.playlist?.public && m.playlist.url && (
                  <span className="text-accent" title="Has a Spotify playlist">●</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <Card padding="p-0" className="min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 border-b border-white/[0.07] p-4 sm:p-5">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">{monthLabel(active)}</h1>
            <p className="mt-0.5 text-sm text-zinc-400">
              {summary?.songs ?? 0} songs from {summary?.contributors ?? 0} people
              {active === current && " · month in progress"}
            </p>
          </div>
          <PlaylistLink playlist={summary?.playlist ?? null} />
        </div>
        {songs ? (
          <>
            <Posters songs={songs} />
            <SongList key={active} songs={songs} timeZone={timeZone} />
          </>
        ) : failed === active ? (
          <p className="p-5 text-sm text-red-300">Couldn&apos;t load this month. Refresh the page to try again.</p>
        ) : (
          <div className="space-y-3 p-5" role="status" aria-label="Loading songs">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-white/5" />
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}

/** Links to a public playlist; a private one opens only for its owner, so say so instead. */
function PlaylistLink({ playlist }: { playlist: ShareMonth["playlist"] }) {
  if (playlist?.public === false) {
    return <span className="text-sm text-zinc-500">Playlist is private</span>;
  }
  if (!playlist?.url) return null;
  return (
    <div className="sm:text-right">
      <a
        href={playlist.url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-black hover:bg-[#3be477]"
      >
        Open playlist in Spotify ↗
      </a>
      {playlist.public === null && (
        <p className="mt-1 text-xs text-zinc-500">If it&apos;s private, only its owner can open it.</p>
      )}
    </div>
  );
}
