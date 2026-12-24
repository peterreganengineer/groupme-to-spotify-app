"use client";

import { useRouter } from "next/navigation";
import { MonthPicker } from "./ui";

/** Phone-sized month picker for the share page, where the month lives in the URL. */
export function ShareMonthPicker({ basePath, ...props }: {
  basePath: string;
  months: { month: string; songs: number }[];
  active: string;
}) {
  const router = useRouter();
  return <MonthPicker {...props} onSelect={(m) => router.push(`${basePath}?month=${m}`, { scroll: false })} />;
}
