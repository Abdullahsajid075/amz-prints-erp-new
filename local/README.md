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
- **Moving the online ERP:** the setup page can fill an empty Supabase project with this
  computer's data and the full schema. `SUPABASE_URL` and `SUPABASE_API_KEY` of the online
  API are then changed by hand in Hostinger.
- **Separate from the online ERP:** nothing syncs back. Orders from the website and
  links sent to customers use the online ERP.
- **Other office computers:** off by default. It can be turned on only when staff
  sessions are signed (`api/_lib/lib/signedToken.js`).

Build: `npm ci` in `api`, `frontend` and `local`, then `node local/build/prepare.mjs`.
Test: `npm test` in `local`, as a normal user (PostgreSQL refuses to run as root).
The Windows installer is built by the "Local ERP installer" workflow.
