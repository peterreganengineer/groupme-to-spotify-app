import { NextResponse } from "next/server";
import { listGroups } from "@/lib/groupme";
import { ownerOnly } from "@/lib/session";

export const GET = ownerOnly(async () => {
  const groups = await listGroups();
  return NextResponse.json(
    groups.map((g) => ({
      id: g.id,
      name: g.name,
      image: g.image_url,
      messages: g.messages?.count ?? 0,
      last_message_at: g.messages?.last_message_created_at ?? null,
    })),
  );
});
