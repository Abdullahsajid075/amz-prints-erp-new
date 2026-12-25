# AMZ ERP Local

The whole ERP on one office computer, working without internet: its own PostgreSQL
database, the code in `api/` unchanged, and the pages from `frontend/`. Changed rows
go to a second Supabase project every 5 minutes.

- **Setup and backup page:** `http://localhost:3210/local/`, on that computer only.
- **Data:** `%LOCALAPPDATA%\AMZ ERP Data`. Database, settings (including the backup
  project's database password), a log, and 14 daily backup files. It stays after
  uninstalling.
- **Online backup:** the `erp_backup` schema of the Supabase project. Supabase does not
  publish it on its web API. Deleted records are kept there, marked with a date.
- **Online ERP and website:** this computer holds the office's data. The setup page links it
  to the Supabase project of the online API, filling the project first if it is empty.
  `SUPABASE_URL` and `SUPABASE_API_KEY` of the online API are then changed by hand in
  Hostinger. Every 2 minutes changes go both ways (`lib/sync.js`), so products reach the
  website and website orders reach the office. Only changed rows are sent, and photos only
  when new. If both sides changed the same column of a row, the office's value stays and the
  other is noted. Order numbers made here end in `DEX`, online ones in `ONL`.
- **Payments:** enter them on one side. The rows of both sides are kept, but the paid total
  stored on an order is one column, so two payments for one order within the same 2 minutes
  on both sides would leave that total short.
- **Spare online database:** a second project gets a copy every 15 minutes. A button makes
  the two change places; the two values in Hostinger are still changed by hand. The copy
  stops if the spare has entries of its own. Schema changes to the online database
  (`api/migrations`) have to be run on the spare too: the copy brings tables and columns,
  not functions.
- **Other office computers:** off by default. It can be turned on only when staff
  sessions are signed (`api/_lib/lib/signedToken.js`).

Build: `npm ci` in `api`, `frontend` and `local`, then `node local/build/prepare.mjs`.
Test: `npm test` in `local`, as a normal user (PostgreSQL refuses to run as root).
The Windows installer is built by the "Local ERP installer" workflow.
