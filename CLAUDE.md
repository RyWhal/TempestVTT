# TempestTable (TempestVTT)

Vite + React + TypeScript + Konva, Supabase backend, deployed on Cloudflare Pages. Setup and deploy guide: SETUP.md.

## Running checks
- Node 22 is pinned in `.node-version` (Cloudflare Pages also reads it). Prefix commands with `fnm exec --using=22 --`.
- `npx tsc -b`, `npx vitest run`, `npm run build`.
- In the sandbox, `npm ci` needs `--cache "$TMPDIR/npm-cache"`.

## Running it without Supabase
The `tempestvtt-offline` preview in `../.claude/launch.json` (the `~/dev` workspace) runs Vite on :5199 with a dummy Supabase URL. In the page, `await import('/src/stores/sessionStore.ts')` (also `mapStore`, `chatStore`, `playerAccentsStore`) returns the app's own stores. Seed a session, user, map and characters, then pushState to `/play`. Saves fail offline; everything else renders.

## Database
- Migrations are in `supabase/migrations/`. Most were applied by hand in the SQL Editor, so the Supabase migration history is incomplete. Check the live schema before assuming a migration has or hasn't run.
- Apply a migration only with the user's OK. Migration 020 must be live before a frontend build that depends on it is deployed.
- 021 and 022 were written on 2026-12-23 and not applied then. The frontend works before and after either. 021 is additive. 022 closes every table to people who have not joined it: apply it only after 021 is live, the matching frontend is deployed and anonymous sign-ins are on in Supabase. `supabase/rollback/` undoes 022.
- `supabase/tests/members_only.mjs` checks both against an in-memory Postgres; its header says how to run it.

## Design rules
- It should feel like a real table: never enforce what a real table couldn't (no snap-to-grid; fudging is fine).
- Animate single tokens or elements only, never the whole map, board or screen.
- Other players' rolls show as a small popup, and not while the dice tab is open.
