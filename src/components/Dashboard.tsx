/* eslint-disable @next/next/no-img-element -- remote avatars and album art from many hosts */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Logo } from "./SignIn";
import type { MonthSong, MonthSummary } from "@/lib/playlists";

type State = {
  owner: { id: string; name: string | null; image: string | null };
  group: { id: string; name: string | null; image: string | null } | null;
  settings: {
    name_template: string;
    playlist_public: boolean;
    auto_enabled: boolean;
    live_updates: boolean;
    timezone: string;
  };
  sync: {
    last_synced_at: string | null;
    backfill_done: boolean;
    messages_scanned: number;
    last_cron_at: string | null;
    last_cron_result: string | null;
    started: boolean;
  };
  stats: { posts: number; songs: number; contributors: number };
  top: { name: string; avatar: string | null; posts: number }[];
  currentMonth: string;
  months: MonthSummary[];
};

type Group = { id: string; name: string; image: string | null; messages: number; last_message_at: number | null };
type Toast = { kind: "ok" | "error"; text: string } | null;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (res.status === 401) {
    window.location.reload();
    throw new Error("Signed out");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const monthLabel = (key: string) => `${MONTHS[+key.slice(5) - 1]} ${key.slice(0, 4)}`;

function ago(iso: string | null) {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default function Dashboard() {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [syncing, setSyncing] = useState<null | "new" | "history">(null);
  const [showSettings, setShowSettings] = useState(false);
  const [pickGroup, setPickGroup] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const s = await api<State>("/api/state");
      setState(s);
      setLoadError(null);
      return s;
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    // Initial load of dashboard data.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const activeMonth = selected ?? state?.months[0]?.month ?? null;

  async function sync(history: boolean) {
    setSyncing(history ? "history" : "new");
    let scanned = 0;
    let newSongs = 0;
    try {
      // Each call works for ~25s; keep going until history is fully imported.
      for (;;) {
        const r = await api<{ scanned: number; newSongs: number; backfillDone: boolean }>("/api/sync", {
          method: "POST",
          body: JSON.stringify({ backfill: history }),
        });
        scanned += r.scanned;
        newSongs += r.newSongs;
        await refresh();
        if (!history || r.backfillDone || r.scanned === 0) break;
      }
      setToast({ kind: "ok", text: `Read ${scanned.toLocaleString()} messages · ${newSongs} new songs` });
    } catch (err) {
      setToast({ kind: "error", text: (err as Error).message });
    } finally {
      setSyncing(null);
    }
  }

  if (loadError && !state) {
    return (
      <Shell>
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">{loadError}</p>
      </Shell>
    );
  }
  if (!state) {
    return (
      <Shell>
        <div className="grid animate-pulse gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white/5" />
          ))}
        </div>
      </Shell>
    );
  }

  const playlistsMade = state.months.filter((m) => m.playlist).length;

  return (
    <Shell owner={state.owner} onSettings={() => setShowSettings(true)}>
      {!state.group || pickGroup ? (
        <GroupPicker
          current={state.group?.id ?? null}
          onCancel={state.group ? () => setPickGroup(false) : undefined}
          onPicked={async (g) => {
            if (state.group && g.id !== state.group.id) {
              const ok = confirm(
                `Switch to "${g.name}"? Imported songs from "${state.group.name}" will be cleared here. Playlists already on Spotify are kept.`,
              );
              if (!ok) return;
            }
            try {
              await api("/api/settings", { method: "PUT", body: JSON.stringify({ group_id: g.id }) });
              setPickGroup(false);
              setSelected(null);
              await refresh();
              if (!state.group || g.id !== state.group.id) sync(true);
            } catch (err) {
              setToast({ kind: "error", text: (err as Error).message });
            }
          }}
        />
      ) : (
        <>
          <section className="grid gap-4 lg:grid-cols-3">
            <Card className="flex items-center gap-4">
              <Avatar src={state.group.image} name={state.group.name ?? "?"} size={52} rounded="rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="text-xs uppercase tracking-wider text-zinc-500">GroupMe chat</p>
                <p className="truncate text-lg font-semibold">{state.group.name}</p>
              </div>
              <button onClick={() => setPickGroup(true)} className="text-sm text-zinc-400 hover:text-white">
                Change
              </button>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wider text-zinc-500">Messages</p>
                  <p className="mt-1 text-sm text-zinc-300">
                    Synced {ago(state.sync.last_synced_at)} · {state.sync.messages_scanned.toLocaleString()} read
                  </p>
                </div>
                <Button onClick={() => sync(false)} busy={syncing === "new"} disabled={!!syncing}>
                  Sync now
                </Button>
              </div>
              {!state.sync.backfill_done && (
                <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-white/5 px-3 py-2 text-sm">
                  <span className="text-zinc-400">
                    {syncing === "history"
                      ? `Importing history… back to ${state.months.at(-1) ? monthLabel(state.months.at(-1)!.month) : "…"}`
                      : "Older messages not imported yet"}
                  </span>
                  <button
                    disabled={!!syncing}
                    onClick={() => sync(true)}
                    className="shrink-0 font-medium text-accent hover:underline disabled:opacity-50"
                  >
                    {syncing === "history" ? "Working…" : "Import all"}
                  </button>
                </div>
              )}
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-wider text-zinc-500">Automatic playlists</p>
                <Toggle
                  checked={state.settings.auto_enabled}
                  onChange={async (v) => {
                    await api("/api/settings", { method: "PUT", body: JSON.stringify({ auto_enabled: v }) });
                    refresh();
                  }}
                />
              </div>
              <p className="mt-1 text-sm text-zinc-300">
                {state.settings.auto_enabled
                  ? state.settings.live_updates
                    ? "Daily: this month's playlist grows as songs are shared."
                    : "Each month's playlist is made after the month ends."
                  : "Off. Make playlists by hand below."}
              </p>
              {state.sync.last_cron_at && (
                <p className="mt-2 truncate text-xs text-zinc-500" title={state.sync.last_cron_result ?? ""}>
                  Last run {ago(state.sync.last_cron_at)}: {state.sync.last_cron_result}
                </p>
              )}
            </Card>
          </section>

          <section className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Songs shared" value={state.stats.songs} />
            <Stat label="Months" value={state.months.length} />
            <Stat label="Contributors" value={state.stats.contributors} />
            <Stat label="Playlists made" value={playlistsMade} />
          </section>

          {state.months.length === 0 ? (
            <Card className="mt-6 py-14 text-center">
              <p className="text-lg font-medium">No Spotify songs found yet</p>
              <p className="mt-1 text-sm text-zinc-400">
                {syncing ? "Reading messages…" : "Sync the chat to find songs people have shared."}
              </p>
            </Card>
          ) : (
            <section className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
              <MonthList
                months={state.months}
                current={state.currentMonth}
                active={activeMonth}
                onSelect={setSelected}
                top={state.top}
              />
              {activeMonth && (
                <MonthDetail
                  key={activeMonth}
                  month={activeMonth}
                  summary={state.months.find((m) => m.month === activeMonth)}
                  isCurrent={activeMonth === state.currentMonth}
                  onChanged={refresh}
                  setToast={setToast}
                />
              )}
            </section>
          )}
        </>
      )}

      {showSettings && (
        <SettingsDialog
          state={state}
          onClose={() => setShowSettings(false)}
          onSaved={() => {
            setShowSettings(false);
            refresh();
            setToast({ kind: "ok", text: "Settings saved" });
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full px-5 py-2.5 text-sm font-medium shadow-2xl ${
            toast.kind === "ok" ? "bg-accent text-black" : "bg-red-500 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}
    </Shell>
  );
}

function Shell({
  children,
  owner,
  onSettings,
}: {
  children: React.ReactNode;
  owner?: State["owner"];
  onSettings?: () => void;
}) {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <header className="flex items-center gap-3 py-6">
        <Logo size={36} />
        <span className="text-lg font-semibold tracking-tight">GroupMe → Spotify</span>
        <div className="flex-1" />
        {onSettings && (
          <button onClick={onSettings} className="rounded-full px-3 py-1.5 text-sm text-zinc-400 hover:bg-white/5 hover:text-white">
            Settings
          </button>
        )}
        {owner && (
          <div className="flex items-center gap-2">
            <Avatar src={owner.image} name={owner.name ?? owner.id} size={32} />
            <button
              className="hidden text-sm text-zinc-400 hover:text-white sm:block"
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                window.location.reload();
              }}
            >
              Sign out
            </button>
          </div>
        )}
      </header>
      {children}
    </div>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5 ${className}`}>{children}</div>;
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <p className="text-3xl font-semibold tabular-nums tracking-tight">{value.toLocaleString()}</p>
      <p className="mt-1 text-sm text-zinc-400">{label}</p>
    </Card>
  );
}

function Button({
  children,
  onClick,
  busy,
  disabled,
  variant = "primary",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  busy?: boolean;
  disabled?: boolean;
  variant?: "primary" | "ghost";
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
        variant === "primary"
          ? "bg-accent text-black hover:bg-[#3be477]"
          : "border border-white/15 text-zinc-200 hover:bg-white/5"
      }`}
    >
      {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />}
      {children}
    </button>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-accent" : "bg-zinc-700"}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}

function Avatar({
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

function MonthList({
  months,
  current,
  active,
  onSelect,
  top,
}: {
  months: MonthSummary[];
  current: string;
  active: string | null;
  onSelect: (m: string) => void;
  top: State["top"];
}) {
  return (
    <div className="space-y-6">
      <Card className="p-2">
        <ul className="scrollbar-thin max-h-[560px] overflow-y-auto">
          {months.map((m) => {
            const pending = m.playlist ? Math.max(0, m.songs - m.playlist.synced) : 0;
            return (
              <li key={m.month}>
                <button
                  onClick={() => onSelect(m.month)}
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
                  {m.playlist ? (
                    pending ? (
                      <span className="text-xs text-amber-300">+{pending}</span>
                    ) : (
                      <span className="text-accent" title="Playlist up to date">●</span>
                    )
                  ) : (
                    <span className="text-zinc-600" title="No playlist yet">○</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      {top.length > 0 && (
        <Card>
          <p className="mb-3 text-xs uppercase tracking-wider text-zinc-500">Top sharers, all time</p>
          <ol className="space-y-2.5">
            {top.map((t, i) => (
              <li key={i} className="flex items-center gap-3 text-sm">
                <span className="w-4 text-zinc-500 tabular-nums">{i + 1}</span>
                <Avatar src={t.avatar} name={t.name} size={26} />
                <span className="flex-1 truncate">{t.name}</span>
                <span className="tabular-nums text-zinc-400">{t.posts}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}

function MonthDetail({
  month,
  summary,
  isCurrent,
  onChanged,
  setToast,
}: {
  month: string;
  summary?: MonthSummary;
  isCurrent: boolean;
  onChanged: () => Promise<unknown>;
  setToast: (t: Toast) => void;
}) {
  const [songs, setSongs] = useState<MonthSong[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ songs: MonthSong[] }>(`/api/months/${month}`);
      setSongs(r.songs);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [month]);

  useEffect(() => {
    // Load this month's tracks when it is selected.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, summary?.songs]);

  const pending = songs?.filter((s) => !s.in_playlist && !s.unavailable).length ?? 0;
  const posters = useMemo(() => {
    const counts = new Map<string, { name: string; avatar: string | null; n: number }>();
    for (const s of songs ?? [])
      for (const p of s.posted_by) {
        const c = counts.get(p.name) ?? { ...p, n: 0 };
        c.n++;
        counts.set(p.name, c);
      }
    return [...counts.values()].sort((a, b) => b.n - a.n);
  }, [songs]);

  async function build() {
    setBuilding(true);
    try {
      const r = await api<{ created: boolean; added: number; name: string; url: string | null }>(
        `/api/months/${month}/playlist`,
        { method: "POST" },
      );
      setToast({
        kind: "ok",
        text: r.created ? `Created "${r.name}" with ${r.added} songs` : `Added ${r.added} songs to "${r.name}"`,
      });
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      setToast({ kind: "error", text: (err as Error).message });
    } finally {
      setBuilding(false);
    }
  }

  const playlist = summary?.playlist;

  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center gap-4 border-b border-white/[0.07] p-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold tracking-tight">{monthLabel(month)}</h2>
          <p className="mt-0.5 text-sm text-zinc-400">
            {summary?.songs ?? 0} songs from {summary?.contributors ?? 0} people
            {isCurrent && " · month in progress"}
          </p>
        </div>
        {playlist?.url && (
          <a
            href={playlist.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/5"
          >
            Open in Spotify ↗
          </a>
        )}
        {!playlist ? (
          <Button onClick={build} busy={building} disabled={!songs?.length}>
            Create playlist
          </Button>
        ) : pending > 0 ? (
          <Button onClick={build} busy={building}>
            Add {pending} new {pending === 1 ? "song" : "songs"}
          </Button>
        ) : (
          <span className="text-sm font-medium text-accent">✓ Up to date</span>
        )}
      </div>

      {posters.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto border-b border-white/[0.07] px-5 py-3 text-xs text-zinc-400">
          {posters.slice(0, 8).map((p) => (
            <span key={p.name} className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/5 py-1 pl-1 pr-2.5">
              <Avatar src={p.avatar} name={p.name} size={20} />
              {p.name.split(" ")[0]} <span className="text-zinc-500">{p.n}</span>
            </span>
          ))}
        </div>
      )}

      {error && <p className="p-5 text-sm text-red-300">{error}</p>}
      {!songs && !error && (
        <div className="space-y-3 p-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-white/5" />
          ))}
        </div>
      )}
      {songs && (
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
                  {s.unavailable ? "Unavailable track" : (s.name ?? s.track_id)}
                </a>
                <p className="truncate text-sm text-zinc-400">{s.artists ?? " "}</p>
              </div>
              <div className="hidden items-center sm:flex" title={s.posted_by.map((p) => p.name).join(", ")}>
                {s.posted_by.slice(0, 3).map((p, j) => (
                  <span key={j} className={j ? "-ml-2" : ""}>
                    <Avatar src={p.avatar} name={p.name} size={24} />
                  </span>
                ))}
              </div>
              <span className="hidden w-16 text-right text-xs text-zinc-500 md:block">
                {new Date(s.first_posted_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </span>
              <span className="w-10 text-right text-xs tabular-nums text-zinc-400" title="Likes on the message">
                {s.reactions > 0 ? `♥ ${s.reactions}` : ""}
              </span>
              <span
                className={`w-4 text-center text-xs ${s.in_playlist ? "text-accent" : "text-zinc-600"}`}
                title={s.in_playlist ? "In playlist" : "Not in playlist yet"}
              >
                {s.in_playlist ? "✓" : "·"}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function GroupPicker({
  current,
  onPicked,
  onCancel,
}: {
  current: string | null;
  onPicked: (g: Group) => void;
  onCancel?: () => void;
}) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    api<Group[]>("/api/groups").then(setGroups, (e) => setError(e.message));
  }, []);

  const shown = (groups ?? []).filter((g) => g.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <Card className="mx-auto max-w-2xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Which GroupMe chat?</h2>
          <p className="mt-1 text-sm text-zinc-400">Songs shared in this chat go into the monthly playlists.</p>
        </div>
        {onCancel && (
          <button onClick={onCancel} className="text-sm text-zinc-400 hover:text-white">
            Cancel
          </button>
        )}
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search your chats"
        className="mt-4 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-accent"
      />
      {error && <p className="mt-4 text-sm text-red-300">{error}</p>}
      {!groups && !error && <p className="mt-4 text-sm text-zinc-500">Loading your chats…</p>}
      <ul className="scrollbar-thin mt-3 max-h-[420px] space-y-1 overflow-y-auto">
        {shown.map((g) => (
          <li key={g.id}>
            <button
              onClick={() => onPicked(g)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/5 ${
                g.id === current ? "bg-white/10" : ""
              }`}
            >
              <Avatar src={g.image} name={g.name} size={40} rounded="rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{g.name}</p>
                <p className="text-xs text-zinc-500">{g.messages.toLocaleString()} messages</p>
              </div>
              {g.id === current && <span className="text-xs text-accent">Current</span>}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const TIMEZONES = [
  "America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles",
  "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Europe/Berlin", "Asia/Tokyo", "Australia/Sydney", "UTC",
];

function SettingsDialog({ state, onClose, onSaved }: { state: State; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(state.settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = form.name_template
    .replaceAll("{month}", MONTHS[+state.currentMonth.slice(5) - 1])
    .replaceAll("{mon}", MONTHS[+state.currentMonth.slice(5) - 1].slice(0, 3))
    .replaceAll("{mm}", state.currentMonth.slice(5))
    .replaceAll("{year}", state.currentMonth.slice(0, 4))
    .replaceAll("{yy}", state.currentMonth.slice(2, 4))
    .replaceAll("{group}", state.group?.name ?? "GroupMe");
  const zones = TIMEZONES.includes(form.timezone) ? TIMEZONES : [form.timezone, ...TIMEZONES];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#121614] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-xl font-semibold">Settings</h2>

        <label className="mt-5 block text-sm font-medium">Playlist name</label>
        <input
          value={form.name_template}
          onChange={(e) => setForm({ ...form, name_template: e.target.value })}
          className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-accent"
        />
        <p className="mt-1.5 text-xs text-zinc-500">
          Use {"{month}"}, {"{mon}"}, {"{mm}"}, {"{year}"}, {"{yy}"}, {"{group}"}. Preview:{" "}
          <span className="text-zinc-300">{preview}</span>
        </p>

        <label className="mt-5 block text-sm font-medium">Timezone for month boundaries</label>
        <select
          value={form.timezone}
          onChange={(e) => setForm({ ...form, timezone: e.target.value })}
          className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-accent"
        >
          {zones.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>

        <div className="mt-5 space-y-4">
          <Row
            title="Public playlists"
            text="New playlists show on your Spotify profile."
            checked={form.playlist_public}
            onChange={(v) => setForm({ ...form, playlist_public: v })}
          />
          <Row
            title="Automatic playlists"
            text="A daily job syncs the chat and makes each month's playlist."
            checked={form.auto_enabled}
            onChange={(v) => setForm({ ...form, auto_enabled: v })}
          />
          <Row
            title="Update this month's playlist daily"
            text="Off: the playlist is made once the month is over."
            checked={form.live_updates}
            onChange={(v) => setForm({ ...form, live_updates: v })}
          />
        </div>

        {error && <p className="mt-4 text-sm text-red-300">{error}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            busy={saving}
            onClick={async () => {
              setSaving(true);
              setError(null);
              try {
                await api("/api/settings", { method: "PUT", body: JSON.stringify(form) });
                onSaved();
              } catch (err) {
                setError((err as Error).message);
                setSaving(false);
              }
            }}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}

function Row({
  title,
  text,
  checked,
  onChange,
}: {
  title: string;
  text: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-zinc-500">{text}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} />
    </div>
  );
}
