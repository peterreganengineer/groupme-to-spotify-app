import { currentOwner } from "@/lib/session";
import Dashboard from "@/components/Dashboard";
import SignIn from "@/components/SignIn";

const REQUIRED_ENV = ["SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET", "GROUPME_TOKEN", "SESSION_SECRET"];

export default async function Home({ searchParams }: PageProps<"/">) {
  const { error } = await searchParams;
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) missing.unshift("DATABASE_URL");
  if (missing.length) return <SignIn missing={missing} />;

  let owner: string | null = null;
  let dbError: string | null = null;
  try {
    owner = await currentOwner();
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
  }
  if (!owner) return <SignIn error={dbError ?? (typeof error === "string" ? error : undefined)} />;
  return <Dashboard />;
}
