# keepalive

A Cloudflare Worker whose only job is to keep free Supabase projects from
pausing (they pause after 7 days without activity).

- Runs **every 3 days** at 06:00 UTC from Cloudflare's own cron - no repo
  activity, no PC, no GitHub Actions 60-day rule.
- Makes one tiny read per project in `PROJECTS` (`worker.js`).
- Has **no public URL** (`workers_dev = false`); it exists only for the cron.

## Add a vendor

1. Add one entry to `PROJECTS` in `worker.js`:
   `{ name, url, key, table }` - the publishable (anon) key, never a secret.
2. Deploy (see below).

## Deploy

Needs a Cloudflare account with a `workers.dev` subdomain registered (the API
requires one even for cron-only workers) and `wrangler` logged in:

```
wrangler login
cd keepalive
wrangler deploy
```

The deploy output ends with `schedule: 0 6 */3 * *` when the cron is live.
