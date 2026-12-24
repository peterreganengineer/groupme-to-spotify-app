import { db, type Settings } from "./db";

export type Contributor = {
  id: string;
  name: string;
  avatar: string | null;
  /** Different songs shared. */
  songs: number;
  /** Likes on the messages those songs were in. */
  likes: number;
  likes_per_share: number;
  /** Most months in a row with at least one song. */
  streak: number;
};

type Person = { name: string; avatar: string | null };
type Track = { track_id: string; name: string | null; artists: string | null; image_url: string | null };

export type Highlights = {
  mostLiked: (Track & { sharer: string; likes: number }) | null;
  anthem: (Track & { people: number }) | null;
  crowdPleaser: (Person & { likes_per_share: number }) | null;
  streak: (Person & { months: number }) | null;
  trendsetter: (Person & { songs: number }) | null;
  nightOwl: (Person & { songs: number }) | null;
};

export type ContributorStats = { people: Contributor[]; highlights: Highlights };

/** Averages from only a few messages are mostly luck, so rank them only past this many. */
export const MIN_SHARES_FOR_AVERAGE = 20;
const LEADERBOARD_SIZE = 20;

type Row = Contributor & { shares: number; trendsetting: number; night: number };

/** All-time leaderboard and highlights, from what's already in Postgres. */
export async function contributorStats(settings: Settings): Promise<ContributorStats> {
  const s = await db();
  const tz = settings.timezone;
  const [rows, [mostLiked], [anthem]] = await Promise.all([
    s<Row[]>`
      with p as (
        select *, created_at at time zone ${tz} as local from posts where user_id is not null
      ),
      -- One message can hold several songs; count its likes once.
      msg as (
        select user_id, message_id, max(reaction_count) as likes from p group by 1, 2
      ),
      liked as (
        select user_id, count(*)::int as shares, sum(likes)::int as likes from msg group by 1
      ),
      totals as (
        select user_id as id,
               coalesce((array_agg(sender_name order by created_at desc))[1], 'Unknown') as name,
               (array_agg(sender_avatar order by created_at desc))[1] as avatar,
               count(distinct track_id)::int as songs,
               count(distinct track_id) filter (where extract(hour from local) < 5)::int as night
        from p group by 1
      ),
      active as (
        select distinct user_id, (extract(year from local) * 12 + extract(month from local))::int as m from p
      ),
      -- Consecutive months share the same (month - position) value.
      runs as (
        select user_id, count(*)::int as len
        from (select user_id, m - row_number() over (partition by user_id order by m) as run from active) a
        group by user_id, run
      ),
      streaks as (select user_id, max(len)::int as streak from runs group by 1),
      firsts as (
        select distinct on (track_id) track_id, user_id from p order by track_id, created_at, message_id
      ),
      trends as (
        select f.user_id, count(*)::int as trendsetting from firsts f
        where exists (select 1 from p where p.track_id = f.track_id and p.user_id <> f.user_id)
        group by 1
      )
      select t.*, l.shares, l.likes, st.streak, coalesce(tr.trendsetting, 0) as trendsetting,
             round(l.likes::numeric / l.shares, 1)::float8 as likes_per_share
      from totals t
      join liked l on l.user_id = t.id
      join streaks st on st.user_id = t.id
      left join trends tr on tr.user_id = t.id
      order by t.songs desc, l.likes desc, t.id`,
    s<NonNullable<Highlights["mostLiked"]>[]>`
      select p.track_id, coalesce(p.sender_name, 'Unknown') as sharer, p.reaction_count as likes,
             t.name, t.artists, t.image_url
      from posts p left join tracks t on t.track_id = p.track_id
      where p.reaction_count > 0
      order by p.reaction_count desc, p.created_at desc limit 1`,
    s<NonNullable<Highlights["anthem"]>[]>`
      select a.*, t.name, t.artists, t.image_url
      from (select track_id, count(distinct user_id)::int as people from posts
            group by 1 having count(distinct user_id) > 1
            order by 2 desc, count(*) desc, track_id limit 1) a
      left join tracks t on t.track_id = a.track_id`,
  ]);

  const best = (key: keyof Row, from: readonly Row[] = rows) =>
    from.reduce<Row | null>((top, r) => (Number(r[key]) > Number(top?.[key] ?? 0) ? r : top), null);
  const person = (r: Row): Person => ({ name: r.name, avatar: r.avatar });
  const regulars = rows.filter((r) => r.shares >= MIN_SHARES_FOR_AVERAGE);
  const pleaser = best("likes_per_share", regulars);
  const streaker = best("streak");
  const setter = best("trendsetting");
  const owl = best("night");

  // Enough people to fill the leaderboard however it's sorted.
  const keep = new Set([
    ...rows.slice(0, LEADERBOARD_SIZE),
    ...(["likes", "streak"] as const).flatMap((k) => [...rows].sort((a, b) => b[k] - a[k]).slice(0, LEADERBOARD_SIZE)),
  ]);

  return {
    people: rows
      .filter((r) => keep.has(r))
      .map(({ id, name, avatar, songs, likes, likes_per_share, streak }) => ({
        id, name, avatar, songs, likes, likes_per_share, streak,
      })),
    highlights: {
      mostLiked: mostLiked ?? null,
      anthem: anthem ?? null,
      crowdPleaser: pleaser && { ...person(pleaser), likes_per_share: pleaser.likes_per_share },
      streak: streaker && { ...person(streaker), months: streaker.streak },
      trendsetter: setter && { ...person(setter), songs: setter.trendsetting },
      nightOwl: owl && { ...person(owl), songs: owl.night },
    },
  };
}
