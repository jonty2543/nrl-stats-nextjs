import { PageHeader } from "@/components/site/ui";
import Players from "./_views/players";
import Draft from "./_views/draft";
import MyTeam from "./_views/my-team";
import Analysis from "./_views/analysis";

export const dynamic = "force-dynamic";

export default async function FantasyPage({ searchParams }: { searchParams: Promise<{ view?: string; analytics?: string }> }) {
  const params = await searchParams;
  const view = params.view ?? (params.analytics === "1" ? "analysis" : "players");
  const tools = {
    players: { title: "Fantasy players", description: "Projections, breakevens, market watch and player form.", content: <Players /> },
    draft: { title: "Fantasy draft", description: "Compare draft prices and build your shortlist.", content: <Draft /> },
    "my-team": { title: "My team", description: "Plan your team and compare your options for this round.", content: <MyTeam /> },
    analysis: { title: "Fantasy analysis", description: "Explore fantasy trends and the statistics behind them.", content: <Analysis /> },
  };
  const tool = tools[view as keyof typeof tools] ?? tools.players;
  return <><PageHeader title={tool.title} description={tool.description} />{tool.content}</>;
}
