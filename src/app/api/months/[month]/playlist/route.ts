import { NextResponse, type NextRequest } from "next/server";
import { buildPlaylist } from "@/lib/playlists";
import { ownerOnly } from "@/lib/session";

export const maxDuration = 60;

export const POST = ownerOnly(async (_req: NextRequest, ctx: RouteContext<"/api/months/[month]/playlist">) => {
  const { month } = await ctx.params;
  return NextResponse.json(await buildPlaylist(month));
});
