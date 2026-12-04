import { MatchesContent } from "./matches-content";

export const dynamic = "force-dynamic";

export default function MatchesPage({ searchParams }: { searchParams: Promise<{ competition?: string; round?: string; year?: string }> }) {
  return <MatchesContent searchParams={searchParams} />;
}
