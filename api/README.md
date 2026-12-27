# AMZ ERP API — Supabase + Vercel (replaces Google Sheets)

Frontend (`erp.amzprints.com`) still calls `?path=/orders&token=...`. This Node app stores data in **Supabase**. Google Sheets stay as backup until you switch the frontend URL.

**Staff cutover steps:** see [CUTOVER.md](./CUTOVER.md).

## Local

```bash
cd api
cp env.example .env
npm install
npm start
```

Frontend: `REACT_APP_GAS_API_URL=http://localhost:3000`

Health: `http://localhost:3000/health`

## Pages for people, search engines and AI agents

`_lib/lib/agentPages.js` serves the homepage (HTML, or Markdown for `Accept: text/markdown`),
`/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/.well-known/mcp/server-card.json` and a
read-only MCP server at `/mcp` with two tools: `search_products` and `track_order`.
`/` still answers with the health JSON when a client asks for `application/json`.
Requests with `?path=` never reach these pages. Unknown addresses without `?path=` get a real 404.

## Copy live data from GAS

```bash
cd api
# .env must have SUPABASE_* and GAS_API_URL + GAS_ADMIN_PASSWORD
npm run migrate:gas
```

Prints a count table. Re-run until counts match. Does not delete Sheets.

## Vercel (recommended, free)

New Vercel project → Root Directory `api` → env `SUPABASE_URL`, `SUPABASE_API_KEY`, `CORS_ORIGINS`.

Then set frontend `REACT_APP_GAS_API_URL` to that project URL and redeploy.

## Hostinger (optional)

Root `api`, start `server.js` / `npm start`, bind already uses `0.0.0.0`.

## Live order updates

Run [the order sync migration](./migrations/2026-12-08-order-sync.sql) once in the
existing Supabase project's SQL Editor before deploying the updated API and
frontend. It adds an order revision and records IDs changed by order and invoice
writes. Visible ERP tabs share one order list across Orders, the sidebar, the launcher,
and Overview. Orders are loaded once, then the list screens receive changed and
deleted rows. The API uses its existing server-only Supabase key for these
checks.

## Daily backup

The first request of each day (Pakistan time) saves the whole database to `~/erp-backups` on
the web server (`_lib/lib/onlineBackup.js`): 14 daily files and one a month for 6 months.
Administrators see, download and start backups in Settings > System. `ERP_BACKUP_DIR` moves
the folder. Without it only a server with `NODE_ENV=production` makes backups.

To restore, put the file into `%LOCALAPPDATA%\AMZ ERP Data\backups` on the computer with the
local ERP, open `http://localhost:3210/local/` and choose it under "Is computer ki backup file
se wapas". From there the data can be moved into an empty Supabase project.
