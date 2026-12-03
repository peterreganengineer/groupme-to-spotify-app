import { db, getSettings } from "./db";
import { getMessages, reactionCount, type GroupMeMessage } from "./groupme";
import { extractShortLinks, extractTrackIds, resolveShortLink } from "./links";

export type SyncResult = {
  scanned: number;
  newSongs: number;
  backfillDone: boolean;
  oldestSynced: string | null;
};

function byTime(a: GroupMeMessage, b: GroupMeMessage) {
  return a.created_at - b.created_at || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);
}

/** Resolves every short link on a page at once, a few at a time, so one slow page can't eat the time budget. */
async function resolveAll(messages: GroupMeMessage[]) {
  const links = [...new Set(messages.flatMap((m) => extractShortLinks(m.text)))];
  const resolved = new Map<string, string | null>();
  const queue = [...links];
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      for (let link = queue.shift(); link; link = queue.shift()) resolved.set(link, await resolveShortLink(link));
    }),
  );
  return resolved;
}

async function storeSongs(messages: GroupMeMessage[], groupId: string) {
  const s = await db();
  const resolved = await resolveAll(messages);
  // The chat may have been switched while this page was being read.
  const [current] = await s<{ group_id: string | null }[]>`select group_id from settings where id = 1`;
  if (current?.group_id !== groupId) throw new Error("The GroupMe chat was changed during the sync.");
  let inserted = 0;
  for (const m of messages) {
    const ids = extractTrackIds(m.text);
    for (const link of extractShortLinks(m.text)) {
      const id = resolved.get(link);
      if (id && !ids.includes(id)) ids.push(id);
    }
    for (const trackId of ids) {
      const rows = await s`
        insert into posts (message_id, track_id, user_id, sender_name, sender_avatar, reaction_count, created_at)
        values (${m.id}, ${trackId}, ${m.user_id}, ${m.name}, ${m.avatar_url}, ${reactionCount(m)},
                ${new Date(m.created_at * 1000)})
        on conflict (message_id, track_id) do update set reaction_count = excluded.reaction_count
        returning (xmax = 0) as inserted`;
      if (rows[0]?.inserted) inserted++;
    }
  }
  return inserted;
}

/**
 * Pulls new messages from GroupMe, then keeps importing older history until
 * the time budget runs out. Call repeatedly until `backfillDone` is true.
 */
export async function syncMessages({
  budgetMs = 25000,
  backfill = true,
}: { budgetMs?: number; backfill?: boolean } = {}): Promise<SyncResult> {
  const s = await db();
  const settings = await getSettings();
  if (!settings.group_id) throw new Error("Pick a GroupMe group first.");
  const groupId = settings.group_id;
  const deadline = Date.now() + budgetMs;

  let { newest_message_id: newest, oldest_message_id: oldest, backfill_done: done } = settings;
  let scanned = 0; // messages read since the last save
  let total = 0;
  let newSongs = 0;

  const save = () => s`update settings set
      newest_message_id = ${newest}, oldest_message_id = ${oldest}, backfill_done = ${done},
      messages_scanned = messages_scanned + ${scanned}, last_synced_at = now()
    where id = 1 and group_id = ${groupId}`.then(() => {
      total += scanned;
      scanned = 0;
    });

  // First run: start from the latest page.
  if (!newest) {
    const page = (await getMessages(groupId)).sort(byTime);
    scanned += page.length;
    newSongs += await storeSongs(page, groupId);
    newest = page.at(-1)?.id ?? null;
    oldest = page[0]?.id ?? null;
    done = page.length < 100;
    await save();
  }

  // Forward: everything posted since the last sync.
  while (newest && Date.now() < deadline) {
    const page = (await getMessages(groupId, { after_id: newest })).sort(byTime);
    if (!page.length) break;
    scanned += page.length;
    newSongs += await storeSongs(page, groupId);
    newest = page.at(-1)!.id;
    await save();
  }

  // Backward: import older history a page at a time.
  while (backfill && !done && oldest && Date.now() < deadline) {
    const page = (await getMessages(groupId, { before_id: oldest })).sort(byTime);
    if (!page.length) {
      done = true;
    } else {
      scanned += page.length;
      newSongs += await storeSongs(page, groupId);
      oldest = page[0].id;
    }
    await save();
  }

  const [{ min }] = await s<{ min: Date | null }[]>`select min(created_at) from posts`;
  return { scanned: total, newSongs, backfillDone: done, oldestSynced: min?.toISOString() ?? null };
}
