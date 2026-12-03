# Betting snapshot refresh

The betting page reads one private Supabase Storage snapshot, cached by Next for
60 seconds. Odds, model enrichment, images and match context are prepared by a
separate refresh job, never by page requests. Premium checks and personal betting
preferences/tracker data remain separate and are not shared in the snapshot.

## First setup

1. Keep `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` configured locally
   and in Vercel. The service role key must never be public.
2. Optionally set `BETTING_SNAPSHOT_BUCKET`; the default is `shortside-cache`.
   This must be a private bucket.
3. Run `npm run snapshot:betting -- --create-bucket` once to create the private
   bucket and publish the initial snapshot. Subsequent manual refreshes use
   `npm run snapshot:betting`.
4. Set a strong `CRON_SECRET` in Vercel production, then deploy.

## Automatic schedule

`vercel.json` calls `/api/admin/refresh-betting-snapshot` every 15 minutes.
The route accepts GET/POST only with `Authorization: Bearer <CRON_SECRET>`.
Vercel sends this header automatically. There is no development auth bypass.

This frequency requires Vercel Pro/Enterprise. On Hobby, remove this cron entry
and configure an external scheduler or your importer to call the same endpoint
with that header every 15 minutes. Vercel cron runs on production, not previews.

Your upstream odds importer must update at least as often. This job prepares
existing Supabase data; it does not scrape bookmakers or fetch provider prices.

## Freshness and failures

- A complete compressed object is published only after required reads succeed.
- If refresh/upload fails, the previous stored object remains available and the
  endpoint returns HTTP 500 for scheduler monitoring.
- Optional enrichment failures preserve source-summary model values.
- Readers pick up new snapshots within roughly 60 seconds. Open pages refresh
  once a minute while visible without resetting their client-side state.
- The page displays the odds source timestamp and snapshot refresh age. Either
  timestamp over 30 minutes old is flagged as stale, including when the importer
  has stopped updating but snapshot generation still succeeds.
- A missing snapshot displays an unavailable message; it never triggers an
  expensive raw rebuild during page navigation.

Use Vercel cron/function logs to monitor 500 responses. A working local refresh
does not enable the production cron until the deployment and secret are configured.
