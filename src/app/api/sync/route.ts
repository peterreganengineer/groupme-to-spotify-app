import { NextResponse, type NextRequest } from "next/server";
import { ownerOnly } from "@/lib/session";
import { syncMessages } from "@/lib/sync";

export const maxDuration = 60;

export const POST = ownerOnly(async (req: NextRequest) => {
  const { backfill = true } = await req.json().catch(() => ({}));
  return NextResponse.json(await syncMessages({ budgetMs: 25000, backfill }));
});
