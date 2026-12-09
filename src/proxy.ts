import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isPublicRoute = createRouteMatcher([
  "/",
  "/dashboard(.*)",
  "/betting(.*)",
  "/stats(.*)",
  "/fantasy(.*)",
  "/matches(.*)",
  "/billing(.*)",
  "/api/ai/chat(.*)",
  "/api/fantasy-draft-pricing/screenshot(.*)",
  "/api/fantasy/player-comments(.*)",
  "/api/fantasy/player-summaries(.*)",
  "/api/feedback(.*)",
  "/api/lineups/match-detail(.*)",
  "/api/lineups/supplemental(.*)",
  "/api/player-stats(.*)",
  "/api/stats-table",
  "/api/stats/player-plot",
  "/api/team-stats(.*)",
  "/api/team-logos",
  "/api/stripe/checkout(.*)",
  "/api/stripe/portal(.*)",
  "/api/stripe/webhook(.*)",
  "/api/admin/rebuild-public-player-stats(.*)",
  "/api/admin/refresh-betting-snapshot",
  "/api/admin/refresh-stats-cache",
  "/api/admin/capture-fantasy-ownership-snapshot(.*)",
  "/api/archetypes(.*)",
  "/api/chart",
  "/sign-in(.*)",
  "/sign-up(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
