"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Logo } from "./SignIn";
import { MONTHS, monthLabel } from "@/lib/months";
import { Contributors } from "./Contributors";
import { Avatar, Card, MonthPicker, Posters, SongList, Stat } from "./ui";
import type { ContributorStats } from "@/lib/contributors";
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
  share: { enabled: boolean; path: string | null };
  sync: {
    last_synced_at: string | null;
    backfill_done: boolean;
    messages_scanned: number;
    last_cron_at: string | null;
    last_cron_result: string | null;
    started: boolean;
  };
  stats: { posts: number; songs: number; contributors: number };
  contributors: ContributorStats;
  /** Songs whose names haven't been looked up yet. */
  unnamed: number;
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
  const [showLink, setShowLink] = useState(false);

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

  // While the dashboard is open, look up missing song names in the background.
  const [unnamed, setUnnamed] = useState<number | null>(null);
  const hasUnnamed = (state?.unnamed ?? 0) > 0;
  useEffect(() => {
    if (!hasUnnamed) return;
    let stopped = false;
    (async () => {
      for (let stalls = 0; !stopped && stalls < 5; ) {
        const r = await api<{ filled: number; remaining: number }>("/api/names", { method: "POST" });
        if (stopped) return;
        setUnnamed(r.remaining);
        if (r.remaining <= 0) return;
        stalls = r.filled ? 0 : stalls + 1;
        if (!r.filled) await new Promise((res) => setTimeout(res, 10000));
      }
    })().catch(() => setUnnamed(null));
    return () => {
      stopped = true;
    };
  }, [hasUnnamed]);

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
              <button
                onClick={() => setPickGroup(true)}
                disabled={!!syncing}
                title={syncing ? "Wait for the sync to finish" : undefined}
                className="text-sm text-zinc-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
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
                    try {
                      await api("/api/settings", { method: "PUT", body: JSON.stringify({ auto_enabled: v }) });
                      refresh();
                    } catch (err) {
                      setToast({ kind: "error", text: (err as Error).message });
                    }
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

          <section className="mt-4 grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <Stat label="Songs shared" value={state.stats.songs} />
            <Stat label="Months" value={state.months.length} />
            <Stat label="Contributors" value={state.stats.contributors} />
            <Stat label="Playlists made" value={playlistsMade} />
          </section>

          {!!unnamed && unnamed > 0 && (
            <p role="status" className="mt-4 text-sm text-zinc-400">
              Loading song names: {unnamed.toLocaleString()} left. Keep this page open to finish.
            </p>
          )}

          {state.months.length === 0 ? (
            <Card className="mt-6 py-14 text-center">
              <p className="text-lg font-medium">No Spotify songs found yet</p>
              <p className="mt-1 text-sm text-zinc-400">
                {syncing ? "Reading messages…" : "Sync the chat to find songs people have shared."}
              </p>
            </Card>
          ) : (
            <>
            <div className="mt-4">
              <Contributors stats={state.contributors} />
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-zinc-400">Already made playlists for some months on Spotify?</p>
              <Button variant="ghost" onClick={() => setShowLink(true)}>
                Link existing playlists
              </Button>
            </div>
            <section className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-6">
              {activeMonth && <MonthPicker months={state.months} active={activeMonth} onSelect={setSelected} />}
              <MonthList
                months={state.months}
                current={state.currentMonth}
                active={activeMonth}
                onSelect={setSelected}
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
            </>
          )}
        </>
      )}

      {showLink && (
        <LinkDialog
          months={state.months}
          onClose={() => setShowLink(false)}
          onDone={(text) => {
            setShowLink(false);
            refresh();
            setToast({ kind: "ok", text });
          }}
        />
      )}

      {showSettings && (
        <SettingsDialog
          state={state}
          onClose={() => setShowSettings(false)}
          onShareChanged={refresh}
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
        <span className="min-w-0 flex-1 truncate font-semibold sm:text-lg tracking-tight">GroupMe → Spotify</span>
        {onSettings && (
          <button onClick={onSettings} className="shrink-0 rounded-full py-1.5 text-sm text-zinc-400 hover:bg-white/5 hover:text-white sm:px-3">
            Settings
          </button>
        )}
        {owner && (
          <div className="flex items-center gap-2">
            <span className="hidden sm:flex">
              <Avatar src={owner.image} name={owner.name ?? owner.id} size={32} />
            </span>
            <button
              className="shrink-0 text-sm text-zinc-400 hover:text-white"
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

function MonthList({
  months,
  current,
  active,
  onSelect,
}: {
  months: MonthSummary[];
  current: string;
  active: string | null;
  onSelect: (m: string) => void;
}) {
  return (
      <Card padding="p-2" className="hidden lg:block">
        <ul className="scrollbar-thin max-h-[720px] overflow-y-auto">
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
    <Card padding="p-0" className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center gap-4 border-b border-white/[0.07] p-4 sm:p-5">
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

      {songs && <Posters songs={songs} />}

      {error && <p className="p-5 text-sm text-red-300">{error}</p>}
      {!songs && !error && (
        <div className="space-y-3 p-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-white/5" />
          ))}
        </div>
      )}
      {songs && <SongList songs={songs} showInPlaylist />}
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
        className="mt-4 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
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

function SettingsDialog({
  state,
  onClose,
  onSaved,
  onShareChanged,
}: {
  state: State;
  onClose: () => void;
  onSaved: () => void;
  onShareChanged: () => Promise<unknown>;
}) {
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
        className="scrollbar-thin max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-[#121614] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-xl font-semibold">Settings</h2>

        <label className="mt-5 block text-sm font-medium">Playlist name</label>
        <input
          value={form.name_template}
          onChange={(e) => setForm({ ...form, name_template: e.target.value })}
          className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
        />
        <p className="mt-1.5 text-xs text-zinc-500">
          Use {"{month}"}, {"{mon}"}, {"{mm}"}, {"{year}"}, {"{yy}"}, {"{group}"}. Preview:{" "}
          <span className="text-zinc-300">{preview}</span>
        </p>

        <label className="mt-5 block text-sm font-medium">Timezone for month boundaries</label>
        <select
          value={form.timezone}
          onChange={(e) => setForm({ ...form, timezone: e.target.value })}
          className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
        >
          {zones.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>

        <div className="mt-5 space-y-4">
          <Row
            title="Public playlists"
            text="New playlists show on your Spotify profile, and friends can open them from the share page."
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

        <ShareSettings share={state.share} onChanged={onShareChanged} />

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

/** Turns the read-only share page on or off and rotates its link. Saves right away. */
function ShareSettings({ share, onChanged }: { share: State["share"]; onChanged: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const url = share.path ? `${window.location.origin}${share.path}` : null;

  async function update(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings", { method: "PUT", body: JSON.stringify(body) });
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 border-t border-white/10 pt-5">
      <Row
        title="Share with friends"
        text="A read-only page anyone with the link can open, without signing in."
        checked={share.enabled}
        onChange={(v) => update({ share_enabled: v })}
      />
      {share.enabled && url && (
        <div className="mt-3 space-y-2">
          <div className="flex gap-2">
            <input
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-zinc-300 outline-none"
            />
            <Button
              variant="ghost"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <button
            disabled={busy}
            onClick={() => {
              if (confirm("Make a new link? The current link will stop working.")) update({ rotate_share_token: true });
            }}
            className="text-xs text-zinc-400 hover:text-white disabled:opacity-50"
          >
            Make a new link
          </button>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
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

type MyPlaylist = { id: string; name: string; url: string | null; image: string | null; total: number; guess: string | null };

/**
 * Matches existing Spotify playlists to months. Suggestions come from the month
 * in each playlist's name; linking changes nothing on Spotify.
 */
function LinkDialog({
  months,
  onClose,
  onDone,
}: {
  months: MonthSummary[];
  onClose: () => void;
  onDone: (summary: string) => void;
}) {
  const [playlists, setPlaylists] = useState<MyPlaylist[] | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [onlyMatches, setOnlyMatches] = useState(true);
  // Suggestions are worked out once, from the months as they were when the
  // dialog opened, so a dashboard refresh doesn't reset the user's picks.
  const [initialMonths] = useState(months);

  useEffect(() => {
    api<MyPlaylist[]>("/api/spotify-playlists").then(
      (list) => {
        const initial: Record<string, string> = {};
        for (const m of initialMonths) {
          const candidates = list.filter((p) => p.guess === m.month);
          initial[m.month] = m.playlist?.id ?? candidates[0]?.id ?? "";
        }
        setPlaylists(list);
        setChoice(initial);
      },
      (e) => setError((e as Error).message),
    );
  }, [initialMonths]);

  const byId = useMemo(() => new Map((playlists ?? []).map((p) => [p.id, p])), [playlists]);
  const sortedByName = useMemo(
    () => [...(playlists ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    [playlists],
  );
  const current = (month: string) => months.find((m) => m.month === month)?.playlist?.id ?? "";
  const changes = months.filter((m) => (choice[m.month] ?? "") !== current(m.month));

  const usedBy = new Map<string, string[]>();
  for (const [month, id] of Object.entries(choice)) if (id) usedBy.set(id, [...(usedBy.get(id) ?? []), month]);
  const clashes = [...usedBy.values()].filter((ms) => ms.length > 1);

  const rows = months.filter(
    (m) => !onlyMatches || m.playlist || choice[m.month] || playlists?.some((p) => p.guess === m.month),
  );

  async function apply() {
    setError(null);
    let linked = 0;
    let unlinked = 0;
    let missing = 0;
    try {
      for (const [i, m] of changes.entries()) {
        const id = choice[m.month] ?? "";
        setProgress(`${id ? "Linking" : "Unlinking"} ${monthLabel(m.month)} (${i + 1} of ${changes.length})…`);
        if (id) {
          const r = await api<{ missing: number }>(`/api/months/${m.month}/link`, {
            method: "PUT",
            body: JSON.stringify({ playlist_id: id }),
          });
          linked++;
          missing += r.missing;
        } else {
          await api(`/api/months/${m.month}/link`, { method: "DELETE" });
          unlinked++;
        }
      }
      const parts = [];
      if (linked) parts.push(`Linked ${linked} ${linked === 1 ? "playlist" : "playlists"}`);
      if (unlinked) parts.push(`unlinked ${unlinked}`);
      if (linked) parts.push(missing ? `${missing} songs can be added` : "all songs already in them");
      onDone(parts.join(" · "));
    } catch (err) {
      setError((err as Error).message);
      setProgress(null);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-2xl border border-white/10 bg-[#121614] p-4 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-xl font-semibold">Link existing playlists</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Pick the Spotify playlist you already made for each month. Suggestions come from the month in the playlist&apos;s
          name. Linking doesn&apos;t change anything on Spotify: afterwards, a month&apos;s update only adds the songs its
          playlist is missing.
        </p>

        {!playlists && !error && <p className="mt-6 text-sm text-zinc-500">Loading your Spotify playlists…</p>}
        {playlists && (
          <>
            <label className="mt-4 flex items-center gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={onlyMatches} onChange={(e) => setOnlyMatches(e.target.checked)} />
              Only show months with a playlist or a suggestion ({rows.length} of {months.length})
            </label>
            <ul className="scrollbar-thin mt-3 min-h-0 flex-1 divide-y divide-white/[0.05] overflow-y-auto rounded-lg border border-white/[0.07]">
              {rows.map((m) => {
                const value = choice[m.month] ?? "";
                const candidates = playlists.filter((p) => p.guess === m.month);
                const changed = value !== current(m.month);
                const clash = !!value && (usedBy.get(value)?.length ?? 0) > 1;
                const others = candidates.filter((c) => c.id !== value);
                return (
                  <li key={m.month} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1 sm:w-36 sm:flex-none">
                      <p className="text-sm font-medium">{monthLabel(m.month)}</p>
                      <p className="text-xs text-zinc-500">{m.songs} songs shared</p>
                    </div>
                    <select
                      value={value}
                      onChange={(e) => setChoice({ ...choice, [m.month]: e.target.value })}
                      className={`order-1 min-w-0 basis-full rounded-lg border bg-black/30 px-3 py-2 text-base outline-none sm:order-none sm:flex-1 sm:basis-0 sm:text-sm focus:border-accent ${
                        clash ? "border-red-500/60" : changed ? "border-accent/60" : "border-white/10"
                      }`}
                    >
                      <option value="">No playlist</option>
                      {candidates.length > 0 && (
                        <optgroup label="Named for this month">
                          {candidates.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.total})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="All your playlists">
                        {sortedByName.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.total})
                          </option>
                        ))}
                      </optgroup>
                    </select>
                    <span className="w-20 shrink-0 text-right text-xs">
                      {clash ? (
                        <span className="text-red-300">Used twice</span>
                      ) : changed ? (
                        <span className="text-accent">{value ? "Will link" : "Will unlink"}</span>
                      ) : value ? (
                        <span className="text-zinc-500">Linked</span>
                      ) : null}
                    </span>
                    {others.length > 0 && (
                      <p className="order-2 basis-full text-xs sm:order-none sm:pl-[9.75rem] text-amber-300/90">
                        Also named for this month: {others.map((o) => byId.get(o.id)?.name).join(", ")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {error && <p className="mt-4 text-sm text-red-300">{error}</p>}
        {clashes.length > 0 && (
          <p className="mt-4 text-sm text-red-300">A playlist can only belong to one month. Fix the rows marked “Used twice”.</p>
        )}
        <div className="mt-5 flex items-center justify-end gap-3">
          {progress && <span className="mr-auto text-sm text-zinc-400">{progress}</span>}
          <Button variant="ghost" onClick={onClose} disabled={!!progress}>
            Cancel
          </Button>
          <Button onClick={apply} busy={!!progress} disabled={!playlists || !changes.length || clashes.length > 0}>
            {changes.length ? `Save ${changes.length} ${changes.length === 1 ? "change" : "changes"}` : "No changes"}
          </Button>
        </div>
      </div>
    </div>
  );
}
