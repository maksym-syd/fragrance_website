# Scent Tiers

A shared fragrance tier list for a group of friends. The point is to show **where your tastes overlap and differ**: taste-match %, a similarity map, unanimous favourites, the most divisive bottles, note- and accord-level preferences and "try next" picks from your closest match.

Vite + React + TypeScript, plain CSS, Supabase (Postgres, Auth, Realtime), deployed on Vercel. All free tiers.

## How access works

- Every page requires sign-in: **Google** or an **email magic link** (Supabase Auth).
- Whoever creates a room is its **owner**. A room has a 6-character code and a URL like `/r/K7P2QX`.
- Friends can join in two ways:
  - **With the code** (on by default): anyone who signs in and enters the code, or opens `/r/CODE`, can click **Join room**. Their email is added to the invite list automatically.
  - **By email invite:** the owner adds friends' emails on the room's *Members* tab.
- The owner can switch off *"Anyone with the code can join"* to make the room invite-only. Then everyone not on the list sees *"You're not invited to this room — ask the owner to add &lt;their email&gt;"*.
- Either way people are signed in, so their tiers are saved to their account and follow them across devices.
- All of this is enforced by **Row Level Security** in Postgres (`auth.uid()` / `auth.email()`), not just hidden in the UI. In an invite-only room, knowing the code is not enough.
- Members read and write only in rooms they belong to, and you can only change *your own* rankings. Any member can add a fragrance or edit its details. Only the owner can remove a fragrance for everyone (even one a member added themselves), manage invites or delete the room.
- Removing someone's invite cuts their access immediately and deletes their membership and rankings in that room. The UI asks you to confirm first. While code joining is on, they could rejoin with the code, so turn it off first if you want someone out for good.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in values from step 1 below
npm run dev                  # http://localhost:5173
npm test                     # overlap math, catalog, RLS, migration and backfill tests (offline, no Supabase needed)
```

## Setup and deploy

### 1. Create the Supabase project
1. Go to [supabase.com](https://supabase.com) → **New project** (free tier). Pick a region near you and save the database password.
2. Open **Project Settings → API** and copy:
   - **Project URL** → `VITE_SUPABASE_URL`
   - **Publishable** key (`sb_publishable_…`, or the legacy **anon** key) → `VITE_SUPABASE_ANON_KEY`
   - **Secret** key (`sb_secret_…`, or the legacy **service_role** key) → `SUPABASE_SERVICE_ROLE_KEY` (scripts only; never expose it in the browser or prefix it with `VITE_`)

### 2. Run the migration
Open **SQL Editor → New query**, paste the whole of `supabase/migrations/001_init.sql`, and click **Run**. Then do the same with `002_join_by_code.sql`, `003_fragrance_details.sql` and `004_owner_only_remove.sql`. Run the migration files in number order.
(Or with the Supabase CLI: `supabase link --project-ref <ref> && supabase db push`.)

This creates the tables, constraints, RLS policies and the `create_room` function, and adds `members`, `fragrances` and `rankings` to the `supabase_realtime` publication. To confirm, check **Database → Publications → supabase_realtime** for those three tables.

### 3. Enable Google sign-in
1. In [Google Cloud Console](https://console.cloud.google.com/):
   1. Create (or pick) a project.
   2. **APIs & Services → OAuth consent screen**: choose *External*, fill in the app name and support email, and add the scopes `email`, `profile` and `openid`. While the app is in *Testing*, add your friends as **test users**, or click **Publish app**. With only these basic scopes, publishing needs no Google review.
   3. **APIs & Services → Credentials → Create credentials → OAuth client ID** → *Web application*.
      - **Authorized JavaScript origins:** `http://localhost:5173` and `https://YOUR-APP.vercel.app`
      - **Authorized redirect URIs:** `https://YOUR-PROJECT.supabase.co/auth/v1/callback`. This must be the *Supabase* callback, which is shown on the Google provider page in Supabase. Do not use your app's URL here.
   4. Copy the **Client ID** and **Client secret**.
2. In Supabase, go to **Authentication → Sign In / Providers → Google**, enable it, and paste the client ID and secret.

### 4. Allow your redirect URLs (Google *and* magic links need this)
Supabase **Authentication → URL Configuration**:
- **Site URL:** `https://YOUR-APP.vercel.app`
- **Redirect URLs** (add each):
  - `http://localhost:5173/**`
  - `https://YOUR-APP.vercel.app/**`
  - optional, for Vercel preview deploys: `https://*-YOUR-VERCEL-TEAM.vercel.app/**`

The app sends people back to the page they started on (e.g. `/r/K7P2QX`). That's why the wildcard `/**` is needed.

Email magic links work out of the box (the **Email** provider is enabled by default). The free tier's built-in mailer is rate-limited to a few emails per hour, which is enough for a friend group. For more, set up custom SMTP under **Authentication → Emails**.

### 5. Deploy to Vercel
1. Push this folder to a GitHub repo.
2. Go to [vercel.com](https://vercel.com) → **Add New → Project** and import the repo. Vercel detects Vite (build `npm run build`, output `dist`).
3. Under **Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Do **not** add the service role key.
4. Click **Deploy**. `vercel.json` rewrites all paths to `index.html`, so links like `/r/K7P2QX` work on refresh.
5. Take the final domain back to steps 3 and 4 (Google origins, Site URL, Redirect URLs) if it differs from what you entered.

> Vite inlines `VITE_*` variables **at build time**. If you change them in Vercel, redeploy.

### 6. Verify the security rules against your real project (recommended)
```bash
npm run verify-rls -- --project=<ref>
```
This creates two throwaway users. One builds a room; the other, signed in with the public anon key exactly as a browser would be, tries to read and write it. The script checks that an outsider can't see the room, fragrances, rankings, members or invites, and can't join or invite themselves. It also checks that access works after an invite and disappears after an uninvite, and that a member can't remove a fragrance. Then it deletes everything it created. It needs `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.

`npm test` also runs these policies offline: `src/lib/rls.test.ts` loads the real migration into [PGlite](https://pglite.dev) (Postgres compiled to WASM) with a small stand-in for Supabase's `auth` schema.

### 7. Optional: demo data
```bash
npm run seed -- --yes --invite you@example.com --project=<ref>
```
This creates a "Demo Sniff Club" with 4 fake members (Ana, Ken, Mia, Leo), 13 fragrances and ~38 rankings, and invites your email. Open the printed `/r/CODE`, join, and look at **Overlap**. The fake members are confirmed auth users at `@example.com` addresses with no password, so they can't sign in. You can delete them under **Authentication → Users**. It requires the `--yes` flag and the service role key.

### Writing scripts need `--project=<ref>`
`seed`, `verify-rls` and a real `backfill --no-dry-run` use the service role key, which bypasses RLS. They refuse to start unless you name the project: `--project=<ref>` must equal the subdomain of `VITE_SUPABASE_URL` (`https://<ref>.supabase.co`). Without the flag they print the expected ref and exit. A `localhost`/`127.0.0.1` URL needs no flag. `backup` and `export` only read, so they are not guarded.

## Upgrading a live site to fragrance details

Follow this order. **The new frontend inserts columns that only exist after 003, so adding a fragrance fails if the frontend is deployed first.** Migration 003 is additive and harmless to the old frontend, so applying it early is safe.

Migrations 003 and 004 are independent of each other and can go in either order, but both go before the frontend deploy. 004 changes one policy and no data: only the owner can remove a fragrance. Until the new frontend is live, a member who tries to remove a bottle on the old one sees it vanish and "Saved", then sees it return on reload. Nothing is lost.

1. **Back up.** `npm run backup` writes every table to `exports/backup-<time>/` (gitignored; it contains emails, so keep it private). It only reads.
2. **Apply 003 and 004.** Paste `supabase/migrations/003_fragrance_details.sql` into the Supabase SQL Editor and click **Run**, then do the same with `004_owner_only_remove.sql`. Both are safe to run twice. Check that a fragrance row now has the new columns.
3. **Deploy the frontend.**
4. **Plan.** Take a fresh backup, then build the plan from it. This reads files only and never connects to a database:
   ```bash
   npm run backup
   npm run backfill -- --input exports/backup-<time>/fragrances.json --csv /path/to/parfumo.csv
   ```
   It writes `exports/backfill-plan.json` and `exports/backfill-plan.md`. [`docs/backfill-plan.md`](docs/backfill-plan.md) is a copy made from a sanitized snapshot, for reading ahead.
5. **Review.** Read the markdown. *Auto-matched* rows are exact name and house matches. *Needs review* rows are not applied from the source unless you set `"approved_candidate": <candidate number>` on the row in the JSON. *Unmatched* rows stay empty for members to fill in. House spellings, listed typos and accord words are fixed on every row, from the reviewed maps in `src/lib/reference.ts`.
6. **Apply.** Rehearse first; without `--no-dry-run` nothing is written:
   ```bash
   npm run backfill -- --apply --plan-file exports/backfill-plan.json
   npm run backfill -- --apply --plan-file exports/backfill-plan.json --no-dry-run --project=<ref>
   ```
   The real run needs `SUPABASE_SERVICE_ROLE_KEY`. It takes a fresh backup and stops if that fails. It skips any row that changed since the plan, updates only `fragrances`, by id, and never deletes. It then checks that the row counts of all five tables and a hash of the rankings are identical before and after. To undo it, paste `exports/backfill-rollback-<time>.sql` into the SQL Editor; that restores only the columns it changed, and only on rows that still hold the backfilled values. A row a member edited after the run is left alone.

   > **Do not run `exports/backfill-rollback-2026-11-06-14-40-54.sql`.** It was generated before this guard existed, so it reverts rows unconditionally and would overwrite every member edit made since 2026-11-06. If you need to undo part of that backfill, restore individual rows from the audit log (see "Applying 005 and 006") or from a backup.

## Applying 005 and 006

`005_audit_log.sql` keeps a copy of every deleted row, and of every fragrance before it is edited, in `public.audit_log`. `006_owner_restrict.sql` stops a deleted auth account from taking its rooms with it. Both are applied by hand and are independent of each other and of the frontend. The project is on Supabase Free, which has **no platform backups**, so take your own first.

1. **Back up.** `npm run backup`, and check that `exports/backup-<time>/manifest.json` lists all five tables.
2. **Apply 005.** Paste `supabase/migrations/005_audit_log.sql` into the SQL Editor and click **Run**. Then check:
   ```sql
   select tgname from pg_trigger where tgname like 'audit_%' order by 1;
   -- audit_fragrances, audit_invites, audit_members, audit_rankings, audit_rooms
   select count(*) from public.audit_log;  -- 0
   ```
3. **Apply 006.** First confirm the constraint name:
   ```sql
   select conname from pg_constraint where conrelid = 'public.rooms'::regclass and contype = 'f';
   -- expect exactly: rooms_owner_id_fkey (otherwise edit the name in 006 before running it)
   ```
   Paste `supabase/migrations/006_owner_restrict.sql` and click **Run**. Then check that `confdeltype` is `r` (restrict):
   ```sql
   select conname, confdeltype from pg_constraint where conrelid = 'public.rooms'::regclass and contype = 'f';
   ```
   From now on, deleting a user under **Authentication → Users** fails while they own a room. Delete the room first (it is logged by 005), or hand it over with `update public.rooms set owner_id = '<new owner user id>' where id = '<room id>';`. Deleting a user who owns no rooms works as before: their memberships and rankings are removed (and logged).

Each file ends with its rollback SQL in a comment. Export `audit_log` before rolling back 005.

### Restoring rows from the audit log
For deleted rooms, members, bottles and rankings, use `npm run restore` (see "Restoring data" below); it does the same as the SQL here with safety checks. The SQL is for cases the script doesn't cover, such as undoing an edit.

Only the SQL Editor (or the service role) can read `audit_log`. The app can't. Find what was lost:
```sql
select id, at, actor, table_name, op, old_row
from public.audit_log
where at > now() - interval '1 day'
order by id desc;
```
Put deleted rows back, parents before children. For example, a whole deleted room (replace the room id):
```sql
begin;
insert into public.rooms      select (jsonb_populate_record(null::public.rooms,      old_row)).* from public.audit_log where op = 'DELETE' and table_name = 'rooms'      and old_row->>'id'      = '<room id>';
insert into public.members    select (jsonb_populate_record(null::public.members,    old_row)).* from public.audit_log where op = 'DELETE' and table_name = 'members'    and old_row->>'room_id' = '<room id>';
insert into public.invites    select (jsonb_populate_record(null::public.invites,    old_row)).* from public.audit_log where op = 'DELETE' and table_name = 'invites'    and old_row->>'room_id' = '<room id>';
insert into public.fragrances select (jsonb_populate_record(null::public.fragrances, old_row)).* from public.audit_log where op = 'DELETE' and table_name = 'fragrances' and old_row->>'room_id' = '<room id>';
insert into public.rankings   select (jsonb_populate_record(null::public.rankings,   old_row)).* from public.audit_log where op = 'DELETE' and table_name = 'rankings'   and old_row->>'room_id' = '<room id>';
commit;
```
For a single removed member, run only the `members` and `rankings` lines, filtered on `old_row->>'id'` / `old_row->>'member_id'`. The member's auth user must still exist. Re-add their invite too if the room is invite-only. Fragrances they added had `added_by` cleared when they were removed; that shows up as an `UPDATE` row for `fragrances`.

Undo a fragrance edit from its `UPDATE` row (replace the audit id):
```sql
update public.fragrances f
set (name, house, concentration, notes, perfumers, accords, notes_top, notes_heart, notes_base, release_year) =
    (o.name, o.house, o.concentration, o.notes, o.perfumers, o.accords, o.notes_top, o.notes_heart, o.notes_base, o.release_year)
from public.audit_log a, jsonb_populate_record(null::public.fragrances, a.old_row) o
where a.id = <audit id> and f.id = o.id;
```
That update is itself logged, so it can be undone the same way. The log grows forever; prune it by hand if needed (`delete from public.audit_log where at < now() - interval '1 year';`).

## Scheduled backups

**What Supabase Free keeps:** nothing you can restore yourself. Free projects get no daily backups to download or restore from the dashboard and no point-in-time recovery (both are paid features; check Supabase's pricing page for the current details). Your own `npm run backup` folders and `audit_log` are the only copies. `npm run backup` saves every app table (rooms, invites, members, fragrances, rankings, from migration 007 wants, and from migration 008 owned and wears plus the profile columns on members) **and `audit_log`**, so deleted rows survive even if the log is pruned later. On a database where 007 or 008 isn't applied yet it skips the missing tables (`wants`, `owned`, `wears`) with a note and lists them under `skipped` in `manifest.json`; such a backup, like any taken before those migrations, restores with empty lists, collections and diaries and no bios or signature scents.

To run it weekly on this Mac with launchd (Sundays at 20:00):

1. Run `npm run backup` once by hand so `exports/` exists and you know it works.
2. Copy the template and fill in the paths:
   ```bash
   cp scripts/backup.launchd.plist.example ~/Library/LaunchAgents/com.scenttiers.backup.plist
   pwd                     # the repo folder: replace /ABSOLUTE/PATH/TO/REPO (3 places)
   dirname "$(which npm)"  # replace /ABSOLUTE/DIR/OF/NPM (2 places); node must live there too
   plutil -lint ~/Library/LaunchAgents/com.scenttiers.backup.plist
   ```
3. Load it, and check that it is registered:
   ```bash
   launchctl load ~/Library/LaunchAgents/com.scenttiers.backup.plist
   launchctl list | grep scenttiers                      # a line means it's loaded
   launchctl start com.scenttiers.backup                 # optional: run once now
   tail exports/backup.log                               # each run ends with "-> exports/backup-<time>/"
   ```
4. To stop it: `launchctl unload ~/Library/LaunchAgents/com.scenttiers.backup.plist`, then delete the file.

If the Mac is asleep at the scheduled time, launchd runs the job when it wakes; if it is shut down, that week is skipped. If the repo lives in Documents, Desktop or iCloud Drive, macOS may block the job until you give `npm`/`node` access under **System Settings → Privacy & Security → Files and Folders**. `exports/backup.log` will show the error.

**Keep a copy off this Mac.** A backup on the same laptop dies with the laptop. Every so often, copy the newest `exports/backup-<time>/` folder to an encrypted external disk or a private cloud folder. The backups contain your friends' email addresses, so never put them anywhere shared or public.

**Old backups are never deleted automatically.** Each one is small. Prune by hand when you want to, keeping at least the last few and any taken before a big change: `ls -d exports/backup-*`, then `rm -r exports/backup-<time>` for the ones you no longer need.

## Restoring data

`npm run restore` puts deleted rows back into **one room**, from `audit_log` (`--from-audit`, covers everything deleted since 005 was applied) or from a backup folder (`--from exports/backup-<time>`). It only inserts rows that are missing, parents first (rooms → invites → members → fragrances → rankings → owned → wants → wears). It never changes or deletes an existing row, so anything edited since is kept as it is. Rows that can't go back cleanly are skipped and listed with the reason. Examples: the owner's or member's account no longer exists; the person rejoined under a new membership; someone else took the display name; the room has the same bottle again under a new id; a ranking whose member or bottle is missing. For want-to-smell entries, the same rules the app keeps apply: an entry for a bottle the member has ranked since is skipped, as is one already on their list again. An entry whose bottle can't come back is restored unlinked if it has a Fragrantica id, and skipped if it was only that bottle.

Profiles (migration 008) follow the same rules. A collection entry follows the want-to-smell rules for a missing bottle and is skipped if the perfume is in that member's collection again. It is also skipped if the perfume is on the member's want-to-smell list now: putting it back would delete that want (the database clears your want when you add something to your collection), and restore never deletes. Take it off the list and run the restore again. A diary entry whose bottle can't come back is restored unlinked; diary entries never clash. A member's bio and signature scent come back with the member row. Because members go in before bottles, a signature scent keeps its link to a room bottle only if that bottle is already in the room. Otherwise the link is dropped (its name, house and Fragrantica id stay) and the report lists a warning. This always happens when you restore a whole deleted room. A backup with profile columns can only be restored into a database that has 008.

It is a **dry run by default**: it prints, per table, how many rows it would restore, how many are already there and how many it skips, plus the skip list. Read that first. Then add `--apply --project=<ref>`. That takes a fresh backup (and prints where), inserts, and prints the counts actually inserted. supabase-js can't run a transaction, so a failed write stops at once and reports what got in. Re-running is safe: rows already back are left alone, and a second run inserts nothing.

Times are ISO and best given in UTC (`2026-11-18T19:00:00Z`). To find when something was deleted, and a deleted room's code, use the SQL Editor:
```sql
select at, table_name, old_row->>'code' as code, old_row->>'name' as name, old_row->>'display_name' as member
from public.audit_log where op = 'DELETE' order by id desc limit 50;
```

**An accidentally deleted room** (everything in it comes back, identical, including ids):
```bash
npm run restore -- --room K7P2QX --from-audit --since 2026-11-18T18:00:00Z
npm run restore -- --room K7P2QX --from-audit --since 2026-11-18T18:00:00Z --apply --project=<ref>
```
If it was deleted before 005 was applied, use the last backup instead: `--from exports/backup-<time>`.

**A removed member's rankings** (owner clicked Remove on Ken): `--member` restores Ken's invite, membership (with his bio and signature scent) and rankings, want-to-smell list, collection and wear diary, nothing else.
```bash
npm run restore -- --room K7P2QX --from-audit --since 2026-11-18T18:00:00Z --member Ken
npm run restore -- --room K7P2QX --from-audit --since 2026-11-18T18:00:00Z --member Ken --apply --project=<ref>
```
If Ken already rejoined, his new membership has a new id, so the old one and its rankings are skipped. In that case Ken re-ranks, or you copy the tiers over by hand in SQL. Bottles Ken had added lose their "added by" when he is removed, and an insert-only restore doesn't put that back.

**An unranked bottle** (Ken tapped "Haven't tried" on Aventus): combine `--member` and `--fragrance` to bring back exactly that one ranking.
```bash
npm run restore -- --room K7P2QX --from-audit --since 2026-11-18T18:00:00Z --member Ken --fragrance Aventus
```
then the same with `--apply --project=<ref>`. A bottle the owner removed comes back with `--fragrance Aventus` alone, together with everyone's rankings of it and the want-to-smell and collection entries that were only that bottle. Entries that also had a Fragrantica id, diary entries and signature scents were kept when it was removed, unlinked, and stay that way.

Use `--until <time>` to stop at a time, for example so a deliberate deletion afterwards is not undone. `--member` and `--fragrance` need the room to still exist; to restore a deleted room, run without them. Edits are not restored: to undo a fragrance edit, use the SQL under "Restoring rows from the audit log" above.

## Reference catalog

Autocomplete comes from a static file, `public/catalog/catalog-<hash>.json` (about 53,800 fragrances: 42,400 from Parfumo plus 11,400 that only Fragrantica has; 4.7 MB raw, 1.35 MB gzipped). It's fetched only on the Add and edit screens and is never in the JS bundle. If it fails to load, every field still works as plain text.

Next to it is the Fragrantica perfume table, in two shards: `table-core-<hash>.json` (2.3 MB gzipped: names, slugs, ratings, votes, seasons, gender votes, "reminds me of" links) and `table-composition-<hash>.json` (1.65 MB gzipped: weighted notes, accords, perfumers). It holds every Fragrantica perfume with at least 20 votes and voted notes (about 56,000). The format is in `src/lib/fragrantica-format.ts`; `src/lib/profiles.ts` loads it. The file names are in `src/lib/catalog-manifest.ts` and `src/lib/profiles-manifest.ts`, both generated.

To rebuild, download both CSVs (kept out of git) and run `npm run build-catalog -- /path/to/parfumo.csv /path/to/fragrantica/perfumes.csv /path/to/fragrantica/perfumes.jsonl`. Same inputs, same bytes. Filenames change with the content, so they can be cached forever.

- **Linking:** each Parfumo entry gets its Fragrantica id (`fid`) when the match is safe: exact name, then normalised names (line prefixes, word order, house words), then fuzzy matches, which ship only when both years agree within a year. About 70% of entries are linked, 92% of the 1,000 most popular. Matching is in `scripts/lib/link.ts`, house aliases are the reviewed `HOUSE_LINKS` there. Held, ambiguous and shipped fuzzy links are listed in `docs/fragrantica-links.md`; fix any of them in `scripts/data/fragrantica-overrides.json`.
- **Accords:** bottles store accords in the Parfumo vocabulary, so Fragrantica accords are mapped (`src/lib/accord-map.ts`, reviewed in `docs/accord-mapping.md`); some, like musky and boozy, have no counterpart and are dropped. The table keeps Fragrantica's own accords and note names.
- **Note names:** for the same reason (the room's "By note" overlap compares saved note names), bottles added from Fragrantica store Parfumo's spelling where it is clearly the same note: "agarwood (oud)" → "oud", "lily-of-the-valley" → "lily of the valley", "olibanum" → "frankincense" (`src/lib/note-map.ts`, reviewed in `docs/note-mapping.md`). Anything without a confident equivalent keeps Fragrantica's name. Fragrantica-only catalog entries with no exact Parfumo match drop from 13.1% of note uses to 3.4%.

- **What's in it:** every fragrance row with at least a rating, accord, note or perfumer. After shaves, hair and body products, solids and the like are excluded. Bare name-only rows are dropped because they can't fill anything in. Rating count isn't a threshold, because the source has no count for many of the most famous bottles (Aventus, Sauvage).
- **Limits:** it stops at 2024, and 961 of its 1,452 brands are cut off at exactly 20 rows, so a house being present doesn't mean its bottles are (Lattafa stops before Khamrah). Some houses are missing altogether, and many bottles have accords but no pyramid. Suggestions therefore also draw on what's in the room, and free text always works.
- **Attribution:** data from [Parfumo](https://www.parfumo.com/), scraped and published on [Kaggle](https://www.kaggle.com/datasets/olgagmiufana1/parfumo-fragrance-dataset) by Olga G., curated by Nicolas Foss for [TidyTuesday 2024-12-10](https://github.com/rfordatascience/tidytuesday/tree/main/data/2024/2024-12-10). The add form credits Parfumo and TidyTuesday.
- **Licence:** the TidyTuesday repository is CC0 1.0, but its page for this dataset states no licence for the data itself, and CC0 can only waive rights the repository's authors hold. It doesn't grant anything over Parfumo's content. Check Parfumo's terms and the Kaggle dataset's licence before relying on this data for anything beyond a private friend group.
- **Fragrantica data:** from the [Fragrantica Perfumes Kaggle dataset](https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes), CC BY-NC-SA 4.0. The table files and the Fragrantica parts of the catalog fall under it (see `public/catalog/LICENSE.md`), unlike the MIT app code: non-commercial use only, with attribution, and derived data under the same licence.

## Search and note families

The Search tab (`/r/:code/search`; it replaced the Notes tab, and old `/notes` links redirect) runs over the Fragrantica perfume table above, entirely in the browser: text, note/family/accord weights, filters, sorts in both directions and "smells like" (`src/lib/search.ts`, `src/lib/similar.ts`).

- **Families** group spellings and varieties (Oud = Agarwood (Oud), Oud, Agarwood, Cambodian Oud, ...) without renaming anything: every original note name stays searchable. Search and For you derive them from the table at runtime (`familiesForTable` in `src/lib/families.ts`). Review them in `docs/notes-families.md`, regenerated from the built table by `npm run families-doc`, and correct them in the tables in `src/lib/families.ts`.
- **Weight** is the dataset's 0–100 community-voted prominence, relative to the perfume's strongest note (100). There are no per-note vote counts.
- **Scale check:** `npm run bench:search` times filters, sorts and "smells like" on a synthetic 56k-row table.
- **Keystroke budget:** `npm run bench:catalog` checks that the Add form's catalog name search fits one 16 ms frame on the shipped catalog. Run it on its own: `npm test` keeps only a loose sanity bound (< 100 ms), because the parallel suite loads the CPU.

## Security notes
- The anon key is public by design. RLS is what protects the data, and every table has it enabled with no access for signed-out users.
- With code joining **on**, the room code works like a password: anyone with an account who has the code can join. A code has about a billion possible values, so guessing one is impractical, but don't post it publicly. With code joining **off**, the invite list is the only way in, and a leaked link is useless to anyone whose email isn't on it.
- Anyone you invite can add and edit fragrances, and see everyone's rankings and display names. Only the owner can remove a fragrance. Only the owner sees members' email addresses in the UI. The data itself is still readable by any member through the API, because members can select the `members` table. Invite people you trust.
- Supabase Realtime can't filter `DELETE` events by room. Signed-in users may receive bare primary-key IDs (UUIDs, no content) of rows deleted in other rooms. The app ignores IDs it doesn't recognise.

## Project layout
```
supabase/migrations/001_init.sql  schema, constraints, RLS, create_room(), realtime
supabase/migrations/003_*.sql     perfumers, accords, note pyramid, release year
supabase/migrations/004_*.sql     only the owner can remove a fragrance
supabase/migrations/005_*.sql     audit_log: copy of every deleted row and every fragrance before an edit
supabase/migrations/006_*.sql     an owner's auth account can't be deleted while they own a room
supabase/migrations/008_*.sql     profiles: owned (collection), wears (diary), bio and signature scent on members
scripts/seed.ts                   demo room (flags + --project + service key)
scripts/verify-rls.ts             live RLS check
scripts/backup.ts                 read-only full JSON backup of all tables + audit_log (logic in scripts/lib/backup.ts)
scripts/backup.launchd.plist.example  weekly backup on this Mac (see Scheduled backups)
scripts/restore.ts                insert-only restore of one room from audit_log or a backup (logic in scripts/lib/restore.ts)
scripts/build-catalog.ts          Parfumo + Fragrantica CSVs -> public/catalog/ + docs/fragrantica-links.md, docs/accord-mapping.md, docs/note-mapping.md (logic in scripts/lib/)
scripts/families-doc.ts           built table -> docs/notes-families.md (rules in src/lib/families.ts)
scripts/backfill-details.ts       plan, then apply, fragrance details (logic in scripts/lib/)
src/lib/overlap.ts                pure scoring math (+ overlap.test.ts)
src/lib/taste.ts                  baselines, lift, Your nose, table readings, You vs friend grid (+ taste.test.ts)
src/lib/catalog.ts                catalog loader and search
src/lib/reference.ts              reviewed house, typo and accord maps
src/lib/details.ts                form, catalog and row conversions
src/lib/rls.test.ts               RLS policy tests in PGlite
src/lib/backfill.test.ts          migration and backfill tests in PGlite
src/lib/audit.test.ts             005/006 tests in PGlite
src/lib/restore.test.ts           restore tests in PGlite
src/lib/profile-rls.test.ts       008 tests in PGlite (RLS, want clearing, bottle removal, linking, profile columns)
src/lib/shelfState.ts             client mirror of 008's rules for collections, diaries and profiles (+ shelfState.test.ts)
src/hooks/useRoom.ts              room data, realtime subscription, optimistic writes
src/pages/                        SignIn, Home, Room (+ not-invited and join screens)
src/components/                   MyTiers (dnd-kit), TierSheet, Overlap, YourNose, VersusChart, TagTable, FragRow, AccordsSection, AddFragrance, FragranceForm, Combobox, TokenInput, MembersPanel, ExportBoard
```

## Scoring
Tiers count as S = +2, A = +1, B = 0, C = −1, D = −2; no ranking means "haven't tried". Averages are shown with a sign (+0.8, −1.2, 0), and the export's `score` columns use the same scale.
- **Taste match** for a pair = `100 − mean(|diff|) / 4 × 100` over the fragrances both people ranked. It needs at least 2 in common. Each match is labelled by how much it rests on: *rough* (under 5 shared), *fair* (under 10), *solid* (10+).
- **Closest match** (ordering, and the source of Try next) uses the match shrunk towards chance: `(n × score + 3 × 60) / (n + 3)`, where 60 is what two random rankers would score. So 15 shared at 88% beats 2 shared at 100%. The raw % is what's shown.
- **Everyone loves:** ranked by 2+ people, and every one of them gave A or better.
- **Most divisive:** highest minus lowest tier ≥ 3.
- **Try next:** fragrances you haven't ranked that your closest match rated S or A.
- **Lift** (by note, by accord, Your nose): how far above or below *your own* average you rank bottles with a tag, shrunk when there are few: `count × (avg − your average) / (count + 2)`. ▲/▼ marks ±0.5 or more.
- **By note / By accord:** each person's average tier per tag with its lift, sorted by how much the lifts differ between people (toggle: most common).
- **Your nose:** your strongest pulls and dislikes (notes and accords on 2+ bottles, lift ±0.5+), your average against the room's (5+ ranked), and perfumer or house streaks (3+ bottles). Details and reasoning: [`docs/audit/taste.md`](docs/audit/taste.md).
- **You vs friend:** every bottle you and one friend both ranked, on a 5×5 grid of your tier (across) against theirs (up); the number in each square is how many land there and the dot's area follows it. It opens on your closest match by shrunk score and needs 2+ shared. The line above it counts same-tier and within-one-tier bottles and names the widest split (2+ tiers apart).
