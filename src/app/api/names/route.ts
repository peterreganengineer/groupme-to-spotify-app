import { NextResponse } from "next/server";
import { ownerOnly } from "@/lib/session";
import { fillTrackNames, unnamedTracks } from "@/lib/trackNames";

export const maxDuration = 30;

/** Names a batch of songs. The dashboard calls this until `remaining` is 0. */
export const POST = ownerOnly(async () => {
  const { ids, total } = await unnamedTracks(100);
  const { filled, limited } = await fillTrackNames(ids, { budgetMs: 12000, steady: true });
  return NextResponse.json({ filled: filled.length, remaining: total - filled.length, limited });
});
