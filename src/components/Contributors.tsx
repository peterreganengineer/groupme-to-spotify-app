/* eslint-disable @next/next/no-img-element -- remote avatars and album art from many hosts */
"use client";

import { useState } from "react";
import type { Contributor, ContributorStats, Highlights } from "@/lib/contributors";
import { Avatar, Card } from "./ui";

const SORTS = [
  { key: "songs", label: "Songs", unit: "songs" },
  { key: "likes", label: "Likes", unit: "likes" },
  { key: "streak", label: "Streak", unit: "months" },
] as const;
type SortKey = (typeof SORTS)[number]["key"];

const COLLAPSED = 5;
const EXPANDED = 20;

/** All-time leaderboard with sortable KPIs, next to a few fun highlights. */
export function Contributors({ stats }: { stats: ContributorStats }) {
  if (!stats.people.length) return null;
  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Leaderboard people={stats.people} />
      <HighlightCards highlights={stats.highlights} />
    </section>
  );
}

function Leaderboard({ people }: { people: Contributor[] }) {
  const [sort, setSort] = useState<SortKey>("songs");
  const [expanded, setExpanded] = useState(false);
  const ranked = [...people].sort((a, b) => b[sort] - a[sort] || b.songs - a.songs).slice(0, EXPANDED);
  const max = ranked[0]?.[sort] || 1;
  const unit = SORTS.find((s) => s.key === sort)!.unit;

  return (
    <Card padding="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Top contributors</h2>
          <p className="text-xs text-zinc-500">All time</p>
        </div>
        <div className="flex rounded-full bg-white/5 p-1 text-xs font-medium" role="group" aria-label="Rank by">
          {SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => setSort(s.key)}
              aria-pressed={sort === s.key}
              className={`rounded-full px-3 py-1.5 transition ${
                sort === s.key ? "bg-accent text-black" : "text-zinc-400 hover:text-white"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <ol className="mt-4 space-y-3.5">
        {ranked.slice(0, expanded ? EXPANDED : COLLAPSED).map((p, i) => (
          <li key={p.id} className="flex items-center gap-3">
            <span className="w-5 shrink-0 text-right text-sm tabular-nums text-zinc-500">{i + 1}</span>
            <Avatar src={p.avatar} name={p.name} size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate font-medium">{p.name}</span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {p[sort].toLocaleString("en-US")} <span className="font-normal text-zinc-500">{unit}</span>
                </span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-accent" style={{ width: `${(p[sort] / max) * 100}%` }} />
              </div>
              <p className="mt-1.5 truncate text-xs text-zinc-500">
                {[
                  sort !== "songs" && `${p.songs.toLocaleString("en-US")} songs`,
                  sort !== "likes" && `${p.likes.toLocaleString("en-US")} likes`,
                  `${p.likes_per_share.toFixed(1)} per share`,
                  sort !== "streak" && `${p.streak}-mo streak`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </li>
        ))}
      </ol>

      {ranked.length > COLLAPSED && (
        <button
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="mt-4 w-full rounded-full border border-white/10 py-2 text-sm text-zinc-300 hover:bg-white/5"
        >
          {expanded ? "Show less" : `Show top ${ranked.length}`}
        </button>
      )}
    </Card>
  );
}

function HighlightCards({ highlights: h }: { highlights: Highlights }) {
  const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;
  return (
    <div className="grid auto-rows-fr grid-cols-2 gap-3">
      {h.mostLiked && (
        <Highlight label="Most liked song" track={h.mostLiked} detail={`♥ ${h.mostLiked.likes} · ${h.mostLiked.sharer}`} />
      )}
      {h.anthem && <Highlight label="Group anthem" track={h.anthem} detail={`Shared by ${h.anthem.people} people`} />}
      {h.crowdPleaser && (
        <Highlight label="Crowd pleaser" person={h.crowdPleaser} detail={`${h.crowdPleaser.likes_per_share.toFixed(1)} likes per share`} />
      )}
      {h.streak && <Highlight label="Longest streak" person={h.streak} detail={`${plural(h.streak.months, "month")} in a row`} />}
      {h.trendsetter && (
        <Highlight label="Trendsetter" person={h.trendsetter} detail={`${plural(h.trendsetter.songs, "song")} others shared later`} />
      )}
      {h.nightOwl && (
        <Highlight label="Night owl" person={h.nightOwl} detail={`${plural(h.nightOwl.songs, "song")} from 12 to 5 am`} />
      )}
    </div>
  );
}

function Highlight({
  label,
  detail,
  person,
  track,
}: {
  label: string;
  detail: string;
  person?: { name: string; avatar: string | null };
  track?: { track_id: string; name: string | null; artists: string | null; image_url: string | null };
}) {
  return (
    <Card padding="p-3.5" className="min-w-0">
      <p className="text-xs text-zinc-500">{label}</p>
      <div className="mt-2 flex items-center gap-2.5">
        {track?.image_url ? (
          <img src={track.image_url} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />
        ) : (
          person && <Avatar src={person.avatar} name={person.name} size={36} />
        )}
        <div className="min-w-0">
          {track ? (
            <a
              href={`https://open.spotify.com/track/${track.track_id}`}
              target="_blank"
              rel="noreferrer"
              title={[track.name, track.artists].filter(Boolean).join(" · ")}
              className="block truncate text-sm font-medium hover:underline"
            >
              {track.name ?? "Spotify track"}
            </a>
          ) : (
            <p className="truncate text-sm font-medium">{person?.name}</p>
          )}
          {track?.artists && <p className="truncate text-xs text-zinc-400">{track.artists}</p>}
        </div>
      </div>
      <p className="mt-2 text-xs text-zinc-400">{detail}</p>
    </Card>
  );
}
