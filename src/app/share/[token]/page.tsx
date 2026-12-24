import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Contributors } from "@/components/Contributors";
import { ShareMonthPicker } from "@/components/ShareMonthPicker";
import { Logo } from "@/components/SignIn";
import { Card, Posters, SongList, Stat } from "@/components/ui";
import { contributorStats } from "@/lib/contributors";
import { db } from "@/lib/db";
import { monthLabel } from "@/lib/months";
import { listMonths, monthKeyNow, monthSongs, type MonthSummary } from "@/lib/playlists";
import { settingsForShareToken } from "@/lib/share";

export const metadata: Metadata = {
  // Keep the page out of search results, and the token out of Referer headers
  // sent to Spotify and image hosts.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Read-only view for friends in the chat: months, songs, who shared them, and
 * links to public playlists. Reads only what's already in Postgres and never
 * calls Spotify.
 */
export default async function SharePage({ params, searchParams }: PageProps<"/share/[token]">) {
  const { token } = await params;
  const settings = await settingsForShareToken(token);
  if (!settings) notFound();

  const months = await listMonths(settings);
  const { month: requested } = await searchParams;
  const active = months.find((m) => m.month === requested)?.month ?? months[0]?.month ?? null;
  const summary = months.find((m) => m.month === active);

  // Track details come only from the cache (filled when the owner opens a month),
  // so friends browsing can't use up the owner's Spotify rate limit.
  const songs = active ? await monthSongs(settings, active) : [];

  const s = await db();
  const [stats] = await s<{ songs: number; contributors: number }[]>`
    select count(distinct track_id)::int as songs, count(distinct user_id)::int as contributors from posts`;
  const contributors = await contributorStats(settings);
  const current = monthKeyNow(settings.timezone);
  const basePath = `/share/${encodeURIComponent(token)}`;
  const href = (m: string) => `${basePath}?month=${m}`;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <header className="flex items-center gap-3 py-6">
        <Logo size={36} />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold tracking-tight">{settings.group_name ?? "GroupMe"} songs</p>
          <p className="text-xs text-zinc-500">Every Spotify song shared in the chat, by month</p>
        </div>
      </header>

      <section className="grid grid-cols-3 gap-2 sm:gap-4">
        <Stat label="Songs shared" value={stats.songs} />
        <Stat label="Months" value={months.length} />
        <Stat label="Contributors" value={stats.contributors} />
      </section>

      {months.length === 0 ? (
        <Card className="mt-6 py-14 text-center">
          <p className="text-lg font-medium">No songs yet</p>
          <p className="mt-1 text-sm text-zinc-400">Songs show up here once they&apos;re shared in the chat.</p>
        </Card>
      ) : (
        <>
        <div className="mt-4">
          <Contributors stats={contributors} />
        </div>
        <section className="mt-6 grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-6">
          {active && <ShareMonthPicker basePath={basePath} months={months.map(({ month, songs }) => ({ month, songs }))} active={active} />}
          <Card padding="p-2" className="hidden lg:block">
            <ul className="scrollbar-thin max-h-[720px] overflow-y-auto">
              {months.map((m) => (
                <li key={m.month}>
                  <Link
                    href={href(m.month)}
                    scroll={false}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition ${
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
                  </Link>
                </li>
              ))}
            </ul>
          </Card>

          {active && (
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
              <Posters songs={songs} />
              <SongList songs={songs} timeZone={settings.timezone} />
            </Card>
          )}
        </section>
        </>
      )}
    </div>
  );
}

/** Links to a public playlist; a private one opens only for its owner, so say so instead. */
function PlaylistLink({ playlist }: { playlist: MonthSummary["playlist"] }) {
  if (!playlist?.url) return null;
  if (playlist.public === false) {
    return <span className="text-sm text-zinc-500">Playlist is private</span>;
  }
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
