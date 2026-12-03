const BASE = process.env.GROUPME_API_BASE ?? "https://api.groupme.com/v3";

export type GroupMeMessage = {
  id: string;
  group_id: string;
  user_id: string;
  name: string;
  avatar_url: string | null;
  text: string | null;
  created_at: number;
  favorited_by?: string[];
  reactions?: { type: string; code: string; user_ids: string[] }[];
};

export type GroupMeGroup = {
  id: string;
  name: string;
  image_url: string | null;
  messages: { count: number; last_message_created_at?: number };
  members?: { user_id: string; nickname: string; image_url: string | null }[];
};

function token() {
  const value = process.env.GROUPME_TOKEN;
  if (!value) throw new Error("GROUPME_TOKEN is not set");
  return value;
}

async function get<T>(path: string, params: Record<string, string | number | undefined> = {}) {
  const url = new URL(BASE + path);
  url.searchParams.set("token", token());
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    // GroupMe answers 304 Not Modified when a page has no messages.
    if (res.status === 304) return null;
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`GroupMe ${path} failed: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { response: T };
    return body.response;
  }
}

export async function listGroups(): Promise<GroupMeGroup[]> {
  const groups: GroupMeGroup[] = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await get<GroupMeGroup[]>("/groups", { page, per_page: 100, omit: "memberships" });
    if (!batch?.length) break;
    groups.push(...batch);
    if (batch.length < 100) break;
  }
  return groups;
}

export async function getGroup(groupId: string) {
  return get<GroupMeGroup>(`/groups/${groupId}`);
}

/** Up to 100 messages. With before_id: newest-first older page. With after_id: oldest-first newer page. */
export async function getMessages(
  groupId: string,
  opts: { before_id?: string; after_id?: string; limit?: number } = {},
): Promise<GroupMeMessage[]> {
  const res = await get<{ messages: GroupMeMessage[] }>(`/groups/${groupId}/messages`, {
    limit: opts.limit ?? 100,
    before_id: opts.before_id,
    after_id: opts.after_id,
  });
  return res?.messages ?? [];
}

export function reactionCount(m: GroupMeMessage) {
  if (m.reactions?.length) return m.reactions.reduce((n, r) => n + r.user_ids.length, 0);
  return m.favorited_by?.length ?? 0;
}
