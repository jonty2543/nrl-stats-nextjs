# Short Side NRL rebuild plan

Branch: `feature/landing-page`
Goal: rebuild Short Side NRL with Short Side NBA's design and user experience (layout, header, panels, tables, page structure, URL state), while keeping NRL's own colours. Colours may change after the first pass is reviewed.
Reference implementation: `~/Desktop/NBA/shortside-nba` (`CONTEXT.md`, `docs/design-overhaul-plan.md`, `app/globals.css`, `app/components/SiteHeader.js`, `app/components/DashboardUI.js`).

## Decisions

| # | Decision |
| --- | --- |
| 1 | Rebuild the NBA design in NRL's TypeScript and Tailwind 4 code. Don't copy NBA's JavaScript or CSS files and don't create a shared package. |
| 2 | Keep NRL colours, mapped onto NBA's colour roles (below). Use solid green wherever NBA uses its orange gradient. |
| 3 | Dark only. Remove the light theme, `data-theme` handling and the theme switcher. Use flat backgrounds with no radial gradient. |
| 4 | Flatten routes to `/`, `/betting`, `/stats`, `/fantasy`, `/matches`. Old `/dashboard/*` URLs redirect permanently. |
| 5 | Put the existing pages into these five sections (see the route map). ai, articles and about leave the navigation but their files stay. |
| 6 | The section is called **Betting**, not Props. |
| 7 | NBA's Report section is out of scope. |
| 8 | The uncommitted betting snapshot work goes into the first rebuild commit, and the commit message says so. |
| 9 | Build step by step. Each step must work on its own and gets its own commit. |
| 10 | Upgrade Next to 16.4.2 and React to 19.3.1 as step 0. Clerk stays on 6.x. |
| 11 | Header order: wordmark · Home · Betting · Stats · Fantasy · Matches · account. The Competition toggle goes in each page's filter row. |
| 12 | Home gets NBA's layout and replaces the marketing landing page. Leave marked spaces for static images, which will be supplied later. |
| 13 | Plans and locked-value rules stay the same. Only the look changes, to NBA's blurred value with a lock icon. |
| 14 | Matches is built from existing data: lineups, `nrl_predictions`, `casualty_ward`, `player_stats`. |
| 15 | Times use `Australia/Sydney`, labelled AEST or AEDT. |
| 16 | Stats uses one row of tabs, with the current tab, season, competition and table sorting in the URL. |
| 17 | Before each commit: eslint on changed files, `tsc --noEmit`, and a browser check on desktop and phone. |

## Colour mapping

| NBA role | NBA value | NRL value |
| --- | --- | --- |
| `--background` | `#151a22` | `#111733` |
| `--surface-deep` | `#10151d` | `#0e1b34` |
| `--surface` | `#18212c` | `#11203d` |
| `--surface-strong` | `#202c3a` | `#172746` |
| `--surface-hover` | `#243242` | derive: one step lighter than `#172746` |
| `--line` | `#344355` | `#354971` |
| `--foreground` | `#f3f6fa` | `#f5f7ff` |
| `--muted` | `#b4c0cf` | `#9aa4bf` |
| `--accent` / brand gradient | `#ffad4a` / orange gradient | `#00f58a` solid |
| `--accent-ink` | `#10151d` | `#0e1b34` (dark text on green) |
| `--positive` / `--danger` | `#83d6b0` / `#ffa49c` | keep the NRL chart and percentile colours already defined |

Keep these as Tailwind `@theme` tokens in `src/app/globals.css` (`--color-nrl-*`) so any later colour change happens in one place. Check text contrast on the green accent.

## Layout rules (from NBA)

- Centred content, 1440px max width, 24px side margins on desktop and 16px on phone.
- Spacing steps of 4, 8, 12, 16, 24 and 32px. Panels have a 10px corner radius and a 1px border. Each panel header has a title, a line of context and an optional action.
- Tables run full width with tabular numbers. Don't turn each row into a card.
- Text sizes: body 14–16px, table values 13–14px, labels at least 12px. Page heading 32px on desktop, 26px on phone. Use a condensed display font for section headings.
- Breakpoints: one column below 768px, two columns from 768–1199px, and a 2:1 split on Home from 1200px.
- Only the header sticks to the top of the page. Add a skip link, give each page one `main`, and scope the header CSS to the header component.
- Every data view has loading, empty, error and retry states. Missing values show an em dash, never 0.

## Route map

| New route | Replaces |
| --- | --- |
| `/` | `/` (marketing landing), `/dashboard` |
| `/betting` | `/dashboard/betting` |
| `/stats?view=players` | `/dashboard/players` |
| `/stats?view=teams` | `/dashboard/teams` |
| `/stats?view=compare` | player and team comparison views |
| `/stats?view=plots` | `/dashboard/plots` |
| `/stats?view=rankings` | `/dashboard/rankings` |
| `/stats?view=archetypes` | `/dashboard/archetypes` |
| `/stats?view=hub` | `/dashboard/stats-hub` |
| `/stats/player/[slug]` | `/dashboard/players/[playerSlug]` |
| `/fantasy` (tabs: players, draft, my team, analysis) | `/dashboard/fantasy`, `/fantasy/players`, `/fantasy/draft`, `/fantasy/my-team`, `/fantasy/analysis`, `/fantasy/analytics`, `/fantasy-analysis`, `/fantasy-analytics` |
| `/fantasy/player/[slug]` | `/dashboard/fantasy/[playerSlug]` |
| `/matches` | `/dashboard/lineups` (list part) |
| `/matches/[id]` | lineup match detail |
| `/billing` | `/dashboard/billing`, `/dashboard/billing/return` |
| left alone, not in the nav | `/dashboard/ai`, `/dashboard/articles`, `/dashboard/about` |

Redirects go in `next.config.ts` and are permanent. Add every new route to the public route list in `src/proxy.ts`.

## Steps

### 0. Upgrade
- Upgrade `next` to 16.4.2 and `react`/`react-dom` to 19.3.1, following the migration guide bundled under `node_modules/next/dist/docs/`.
- Commit, including the uncommitted betting snapshot work (decision 8).

### 1. Shell
- Colour tokens and base styles in `globals.css`. Remove the light theme and the switcher.
- A new header, rebuilt from NBA's `SiteHeader`: sticky, two rows on phones, current-page underline in green.
- Shared building blocks rebuilt from NBA's `DashboardUI`: page heading, panel, panel header, filter row, data table wrapper, tabs row, state blocks (loading, empty, error, retry), the lock and blurred-value treatment, and a placeholder for team logos and player images.
- Create the route skeletons (`/betting`, `/stats`, `/fantasy`, `/matches`) using the existing view components. Add the redirects and the `proxy.ts` entries.

### 2. Home
- A short heading and a Stats button.
- This round's fixtures as a horizontal strip (Sydney time). If there are none, show the next round. If there are no future fixtures, link to Matches. Show a clear message if the data fails to load.
- A main panel of analysis tools linking to Betting, Stats, Fantasy and Matches, plus a leaders panel and a compact Fantasy panel.
- Clearly marked spaces with fixed aspect ratios for static images (to be supplied).
- Delete the landing carousel, the scroll hero and the suite tabs once nothing uses them.

### 3. Stats
- One row of tabs: Players · Teams · Compare · Plots · Rankings · Archetypes · Hub.
- The URL holds `view`, `season`, `competition`, and `sort`/`dir` for table views. Unknown or missing values fall back to defaults, and Back and Forward work.
- Restyle the player profile at `/stats/player/[slug]`: game log, trend charts and form.

### 4. Fantasy
- One `/fantasy` page with tabs for players, draft, my team and analysis, plus the fantasy profile at `/fantasy/player/[slug]`.
- Restyle the tables and panels using the shared building blocks. Locked values get the NBA lock treatment.

### 5. Betting
- Restyle `betting-dashboard.tsx` into panels and tables, keeping the snapshot loading, best bets and star ratings.
- Locked values get the NBA treatment. The rules for what's locked don't change.

### 6. Matches
- `/matches`: fixtures and results grouped by round, each with the score or kick-off time, the model's prediction and a lineup status. Includes the Competition toggle.
- `/matches/[id]`: predicted or confirmed lineups, injuries, the prediction, and player stats once the game is played.

## Out of scope
- Report, a light theme, the Clerk 7 upgrade, new data sources and database changes.
- Changes to the ai, articles and about pages.
- Final images, which the user will supply after the first pass.
- Colour changes, which will be reviewed after the first pass.

## First-pass notes (4 December 2026)

What changed from the plan during implementation:

- **Next 16.4.6, not 16.4.2.** 16.4.2 has published security advisories fixed in 16.4.5+, so the upgrade uses the latest patch of the same minor.
- **Stats tabs are Players · Teams · Plots · Rankings · Archetypes.** There is no separate Compare tool in the codebase (comparison lives inside Players and Teams), and Hub already redirected to Players, so neither got its own tab.
- **Stats URL holds `view` and an initial `season` only.** `season` is read on load (Players, Teams), but changing the season inside a view does not write it back to the URL, so Back and Forward only track tab changes. `competition`, `sort` and `dir` are parsed and validated (`src/lib/site/stats-url.ts`), but the views still keep them in their own state. Wiring them up means changing each large view component. Left as follow-up.
- **No `/matches/[id]` route yet.** Match detail opens in place on `/matches` and can be deep-linked as `/matches?round=…#lineups-match-…` (Betting already links this way). A standalone route would duplicate that loader.
- **Fantasy tabs are sub-routes** shown as one tab row: an extra **Overview** tab (`/fantasy`, the existing dashboard), then Players, Draft, My team and Analysis. On a fantasy player profile no tab is marked active.
- **Home images** are dashed placeholders (`ImageSlot`) with fixed aspect ratios: a 16:9 hero and four 4:3 feature previews.
- Betting, Fantasy and Matches views keep their existing inner layouts. They pick up the new shell, colours, type and lock treatment, but their panels were not rebuilt one by one.
- **Locked values:** Betting uses the NBA blurred value with a lock icon. Fantasy only uses the NBA blur strength so far; its lock icons need changes inside `fantasy-dashboard.tsx`.
- **Home** has no separate compact Fantasy panel; Fantasy is one of the four feature panels. Home's error states link to Matches or Stats but have no retry button (they are server-rendered and refresh every 5 minutes).
- **Matches** kick-off times now use Sydney time with an AEST or AEDT label (previously Brisbane, with no label).
