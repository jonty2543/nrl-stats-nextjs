This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Chart PNG endpoint (`/api/chart`)

`GET /api/chart` renders any plot on the site as a PNG, on demand (nothing is stored), for pasting into Canva and similar tools. Each chart's layout is shared with the page (`src/lib/charts`, `src/lib/plots/plots-model.ts`), drawn as SVG and rasterised with resvg using the bundled Geist fonts in `assets/fonts`.

Common params: `w`/`h` (default 1080x608, clamped to 400–2160), `theme=dark|light`, `key`. Responses are cached on the CDN (`s-maxage=600, stale-while-revalidate=86400`). Bad params return 400, an unknown player or team returns 404.

`CHART_API_KEY` is optional. If it's set, every request needs `key=<value>` (401 otherwise). Keyed requests can also use Pro data: the cup, international and origin competitions, the model plots, and seasons before 2025. If it's unset, the endpoint is public and only serves NRL from 2025 on.

| type | What it draws | Params |
| --- | --- | --- |
| `plot` | Any view in the Stats > Plots "View" dropdown | `view` (the dropdown id, e.g. `player_attack_stats`, `team_defense_heatmap`, `team_context_position_share`), then the params of that view's chart below, or for scatters `stat`, `stat2`, `per`, `volume=1`, `aggregation`, `team_stat`, `position`, `team`, `player`, `mode`, `min_mins`, `min_games`, `form`, `prior_games` |
| `round_by_round` | Round by Round bars | `entity=player\|team`, `player`/`team`, `stat`, `direction=for\|against` |
| `halves` | Halves pairing contribution split | `stat`, `sort`, `min_games`, `limit` |
| `heatmap` | Team heatmap / team efficiency heatmap | `direction=for\|against`, `efficiency=1`, `stat`, `per`, `display=average\|total\|percentage`, `sort=<position>`, `order=asc`, `group_ob=1` |
| `share` | Share by starting position | `stat`, `team` (highlight) |
| `archetypes` | Archetypes cluster plots | `position`, `mode=production\|team_share`, `period=2020s\|2010s\|2000s\|all\|l3\|l5\|l10`, `min_games`, `year`, `player`, `drop=<axis>` (2D projection) |

All the Plots types also take `season`, `round` (`all` or 1–31), `last=3|5|10` and `competition`.

Examples:

```
/api/chart?type=round_by_round&player=payne-haas&stat=run_metres
/api/chart?type=plot&view=player_attack_stats&position=fullbacks&stat=run_metres
/api/chart?type=plot&view=team_defense_heatmap&stat=run_metres&sort=middles
/api/chart?type=share&stat=runs&team=broncos
/api/chart?type=archetypes&position=centre&player=stephen-crichton
```

Rate limiting is a Vercel Firewall rule (60 requests/min per IP on `/api/chart`), set in the project dashboard.

To add a chart type, add a `ChartType` (`parse` + `render`) in `src/lib/charts` and register it in `chartTypes` in `chart-types.ts`.

## Stripe Sandbox Setup

Add these variables to `.env.local`:

```bash
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_ID_PRO_MONTHLY=price_...
```

What each value is used for:

- `STRIPE_SECRET_KEY`: server-side Stripe API access for Checkout, customer lookup, and billing portal.
- `STRIPE_WEBHOOK_SECRET`: verifies events sent to `/api/stripe/webhook`.
- `STRIPE_PRICE_ID_PRO_MONTHLY`: the Stripe Price ID for the Pro subscription used by the app.

Local webhook forwarding:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

What the app does with Stripe:

- Signed-in users can start Checkout from the dashboard header or locked Pro callouts.
- Stripe webhooks update Clerk metadata for the user.
- Pro access is granted from Clerk metadata, with the old user allowlist still working as a fallback.

## Summary Jobs

- `scripts/rebuild-fantasy-player-card-summary.mjs` updates `summary.betting_page_summary.games` with `homeTeamLastFive` / `awayTeamLastFive` and `team_last_five_by_match` for betting L5 form pills.

Before testing locally:

1. Create a recurring test-mode Price in Stripe and copy its `price_...` ID into `STRIPE_PRICE_ID_PRO_MONTHLY`.
2. Start the Next.js app with `npm run dev`.
3. Start the Stripe CLI listener and copy the emitted `whsec_...` value into `STRIPE_WEBHOOK_SECRET`.
4. Sign into the app with a Clerk user, click `Go Pro`, and complete Checkout with a Stripe test card.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
