import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Contributors } from "@/components/Contributors";
import { ShareMonths } from "@/components/ShareMonths";
import { Logo } from "@/components/SignIn";
import { Card, Stat } from "@/components/ui";
import { contributorStats } from "@/lib/contributors";
import { db } from "@/lib/db";
import { isMonth, listMonths, monthKeyNow, monthSongs } from "@/lib/playlists";
import { settingsForShareToken } from "@/lib/share";

export const metadata: Metadata = {
  // Keep the page out of search results, and the token out of Referer headers
  // sent to Spotify and image hosts.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Read-only view for friends in the chat: months, songs, who shared them, and
 * links to public playlists. Renders only what's already in Postgres;
 * missing song names load afterwards, without the owner's Spotify quota.
 */
export default async function SharePage({ params, searchParams }: PageProps<"/share/[token]">) {
  const { token } = await params;
  const settings = await settingsForShareToken(token);
  if (!settings) notFound();

  const { month: requested } = await searchParams;
  const s = await db();
  const [months, contributors, [stats], requestedSongs] = await Promise.all([
    listMonths(settings),
    contributorStats(settings),
    s<{ songs: number; contributors: number }[]>`
      select count(distinct track_id)::int as songs, count(distinct user_id)::int as contributors from posts`,
    typeof requested === "string" && isMonth(requested) ? monthSongs(settings, requested) : [],
  ]);
  // An unknown or empty month falls back to the newest one.
  const active = requestedSongs.length ? (requested as string) : (months[0]?.month ?? "");
  const songs = requestedSongs.length || !active ? requestedSongs : await monthSongs(settings, active);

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
        <ShareMonths
          token={token}
          months={months.map((m) => ({
            month: m.month,
            songs: m.songs,
            contributors: m.contributors,
            playlist: m.playlist && {
              url: m.playlist.public === false ? null : m.playlist.url,
              public: m.playlist.public,
            },
          }))}
          current={monthKeyNow(settings.timezone)}
          initialMonth={active}
          initialSongs={songs}
          timeZone={settings.timezone}
        />
        </>
      )}
    </div>
  );
}
