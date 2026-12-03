import { NextResponse } from "next/server";
import { listMyPlaylists } from "@/lib/link";
import { ownerOnly } from "@/lib/session";

export const maxDuration = 60;

/** The owner's Spotify playlists, each with the month its name suggests. */
export const GET = ownerOnly(async () => NextResponse.json(await listMyPlaylists()));
