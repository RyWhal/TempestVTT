// Applies every migration to an in-memory Postgres and checks who can reach
// what. Touches no real database. PGlite is not a dependency of the app:
//   npm i --no-save @electric-sql/pglite
//   node supabase/tests/members_only.mjs        (as the migrations build it)
//   node supabase/tests/members_only.mjs live   (with the folder tables that
//                                                the live database still has)
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const db = await PGlite.create({ extensions: { pgcrypto, uuid_ossp } });
let bad = 0;
const ok = (name, pass, extra = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, extra); };

await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA extensions; GRANT USAGE ON SCHEMA extensions TO PUBLIC;
  CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO PUBLIC;
  CREATE TABLE auth.users (id uuid PRIMARY KEY);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
  CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO PUBLIC;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, bucket_id text, name text);
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT ALL ON storage.objects TO anon, authenticated;
  CREATE PUBLICATION supabase_realtime;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
`);
const files = fs.readdirSync(`${ROOT}/migrations`).filter((f) => f.endsWith('.sql')).sort();
const run = async (path) => {
  try { await db.exec(fs.readFileSync(path, 'utf8')); console.log('applied', path.split('/').pop()); return true; }
  catch (e) { bad++; console.log('FAIL applying', path.split('/').pop(), e.message); return false; }
};
for (const f of files.filter((f) => f < '022')) await run(`${ROOT}/migrations/${f}`);

if (process.argv[2] === 'live') await db.exec(`
  CREATE TABLE IF NOT EXISTS map_folders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid REFERENCES sessions(id) ON DELETE CASCADE, name varchar NOT NULL, sort_order int);
  CREATE TABLE IF NOT EXISTS token_folders (LIKE map_folders INCLUDING ALL);
  ALTER TABLE map_folders ENABLE ROW LEVEL SECURITY; ALTER TABLE token_folders ENABLE ROW LEVEL SECURITY;
  CREATE POLICY "Allow all operations on map folders" ON map_folders FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY "Allow all operations on token folders" ON token_folders FOR ALL USING (true) WITH CHECK (true);`);
const U = { gm: '11111111-1111-1111-1111-111111111111', kal: '22222222-2222-2222-2222-222222222222', eve: '33333333-3333-3333-3333-333333333333' };
for (const id of Object.values(U)) await db.query('INSERT INTO auth.users VALUES ($1)', [id]);
/** Run one statement as a role and user. Returns rows, or {error}. */
const as = async (who, sql, params = []) => {
  await db.exec(`SET app.uid = '${who ? U[who] : ''}'; SET ROLE ${who ? 'authenticated' : 'anon'};`);
  try { const r = await db.query(sql, params); return Object.assign(r.rows, { affected: r.affectedRows }); }
  catch (e) { return { error: e.message, length: -1 }; }
  finally { await db.exec('RESET ROLE'); }
};

console.log('--- 021, still open');
const made = await as('gm', `SELECT * FROM create_table('ABCD-2345', 'Table One', 'Dalinar')`);
ok('create_table returns the session', made[0]?.code === 'ABCD-2345', made.error);
const sid = made[0].id;
const other = (await as('eve', `SELECT * FROM create_table('WXYZ-2345', 'Eve Table', 'Eve')`))[0].id;
ok('easy code refused', /Invalid session code/.test((await as('eve', `SELECT create_table('AAAA', 'x', 'Eve')`)).error));
ok('anon cannot call join_table', /permission denied/.test((await as(null, `SELECT join_table('ABCD-2345','Zed')`)).error));
ok('anon may peek with the code', (await as(null, `SELECT peek_table('abcd-2345') t`))[0].t.players[0].is_gm === true);
ok('peek with a wrong code says nothing', (await as(null, `SELECT peek_table('ZZZZ-9999') t`))[0].t === null);
ok('join with a wrong code returns null', (await as('kal', `SELECT join_table('ZZZZ-9999','Kaladin') id`))[0].id === null);
ok('join returns the id', (await as('kal', `SELECT join_table(' abcd-2345 ','Kaladin') id`))[0].id === sid);
ok('joining twice is fine', (await as('kal', `SELECT join_table('ABCD-2345','Kaladin') id`))[0].id === sid);
ok('nobody reads the member list', /permission denied/.test((await as('kal', `SELECT * FROM session_members`)).error));
ok('old page (anon) still works after 021', (await as(null, `SELECT id FROM sessions`)).length === 2);

const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const [map] = await q(`INSERT INTO maps (session_id,name,image_url,width,height) VALUES ($1,'m','u',10,10) RETURNING id`, [sid]);
const [ch] = await q(`INSERT INTO characters (session_id,name) VALUES ($1,'Kal') RETURNING id, conditions`, [sid]);
ok('conditions default to an empty list', JSON.stringify(ch.conditions) === '[]');
const d = (id) => JSON.stringify({ id, points: [1, 2] });
for (const id of ['a', 'b', 'a']) await as('kal', `SELECT append_map_drawing($1, $2::jsonb)`, [map.id, d(id)]);
ok('append keeps both, adds a repeat once', (await q(`SELECT drawing_data FROM maps WHERE id=$1`, [map.id]))[0].drawing_data.map((x) => x.id).join() === 'a,b');
await as('kal', `SELECT erase_map_drawings($1, ARRAY['a'])`, [map.id]);
ok('erase still works', (await q(`SELECT drawing_data FROM maps WHERE id=$1`, [map.id]))[0].drawing_data.map((x) => x.id).join() === 'b');

console.log('--- 022, members only');
if (!(await run(`${ROOT}/migrations/022_members_only_tables.sql`))) process.exit(1);
const exists = async (t) => (await db.query(`SELECT to_regclass('public.'||$1) IS NOT NULL e`, [t])).rows[0].e;
let tables = ['sessions','maps','characters','session_players','npc_templates','npc_instances','dice_rolls','chat_messages','initiative_entries','initiative_roll_logs','handouts','map_folders','token_folders','character_map_placements','session_player_accents'];
const all = tables; tables = []; for (const t of all) if (await exists(t)) tables.push(t); else console.log('     (no table', t + ')');
await q(`INSERT INTO npc_instances (map_id, position_x, position_y) VALUES ($1,0,0)`, [map.id]);
await q(`INSERT INTO npc_templates (session_id,name) VALUES ($1,'t')`, [sid]);
await q(`INSERT INTO handouts (session_id,title,kind) VALUES ($1,'t','text')`, [sid]);
if (tables.includes('map_folders')) await q(`INSERT INTO map_folders (session_id,name) VALUES ($1,'t')`, [sid]);
if (tables.includes('token_folders')) await q(`INSERT INTO token_folders (session_id,name) VALUES ($1,'t')`, [sid]);
await q(`INSERT INTO character_map_placements (session_id,map_id,character_id) VALUES ($1,$2,$3)`, [sid, map.id, ch.id]);
await q(`INSERT INTO session_player_accents VALUES ($1,'Kaladin','#60a5fa', now()+interval '1 hour')`, [sid]);
await q(`INSERT INTO initiative_entries (session_id,source_type,source_name,rolled_by_username,phase,visibility) VALUES ($1,'player','Kal','Kaladin','fast','public')`, [sid]);
for (const t of tables) {
  const where = t === 'sessions' ? 'id' : 'session_id';
  const anon = await as(null, `SELECT 1 FROM ${t}`);
  const eve = await as('eve', `SELECT 1 FROM ${t} WHERE ${where}=$1`, [sid]);
  ok(`${t}: strangers see nothing`, anon.length <= 0 && eve.length === 0, `anon=${anon.length} eve=${eve.length} ${eve.error ?? ''}`);
  const n = (await q(`SELECT count(*)::int n FROM ${t} WHERE ${where}=$1`, [sid]))[0].n;
  if (!t.match(/dice|chat|logs/)) ok(`${t}: a member sees it`, (await as('kal', `SELECT 1 FROM ${t} WHERE ${where}=$1`, [sid])).length === n && n > 0, `rows=${n}`);
}
for (const [t, sql] of [['maps', `UPDATE maps SET name='hacked' WHERE id='${map.id}'`], ['characters', `DELETE FROM characters WHERE id='${ch.id}'`], ['sessions', `UPDATE sessions SET current_gm_username='Eve' WHERE id='${sid}'`], ['drawings', `SELECT erase_map_drawings('${map.id}', ARRAY['b'])`]]) await as('eve', sql);
ok('a stranger changed nothing', (await q(`SELECT (SELECT name FROM maps WHERE id=$1)||(SELECT count(*) FROM characters)||(SELECT current_gm_username FROM sessions WHERE id=$2)||(SELECT jsonb_array_length(drawing_data) FROM maps WHERE id=$1) x`, [map.id, sid]))[0].x === 'm1Dalinar1');
ok('a stranger cannot add to the table', /row-level security/.test((await as('eve', `INSERT INTO characters (session_id,name) VALUES ('${sid}','x')`)).error));
ok('a member cannot move things to another table', /row-level security/.test((await as('kal', `UPDATE characters SET session_id='${other}' WHERE id='${ch.id}'`)).error));
ok('nobody makes a session behind create_table', /row-level security/.test((await as('eve', `INSERT INTO sessions (code,name) VALUES ('BBBB-2222','x')`)).error));
ok('a member cannot delete the session', (await as('kal', `DELETE FROM sessions WHERE id='${sid}'`)).affected === 0);

console.log('--- what the app does as a member');
ok('player row', (await as('kal', `INSERT INTO session_players (session_id,username,is_gm) VALUES ('${sid}','Kaladin',false) RETURNING id`)).length === 1);
ok('move a token (upsert)', !(await as('kal', `INSERT INTO character_map_placements (session_id,map_id,character_id,position_x) VALUES ('${sid}','${map.id}','${ch.id}',5) ON CONFLICT (map_id,character_id) DO UPDATE SET position_x=5`)).error);
ok('add an NPC, session filled in by the trigger', (await as('gm', `INSERT INTO npc_instances (session_id,map_id,position_x,position_y) VALUES ('${sid}','${map.id}',0,0) RETURNING session_id`))[0]?.session_id === sid);
ok('draw and erase', !(await as('kal', `SELECT append_map_drawing('${map.id}', '{"id":"z"}')`)).error && (await q(`SELECT jsonb_array_length(drawing_data) n FROM maps WHERE id=$1`, [map.id]))[0].n === 2);
ok('claim accent', !(await as('kal', `SELECT * FROM claim_player_accent('${sid}','Kaladin',NULL)`)).error);
ok('settings', (await as('gm', `UPDATE sessions SET enable_plot_dice=true WHERE id='${sid}' RETURNING id`)).length === 1);

const roll = (who, name, vis) => as(who, `INSERT INTO dice_rolls (session_id,username,roll_expression,roll_results,visibility) VALUES ('${sid}','${name}','1d20','{}','${vis}') RETURNING id`);
for (const v of ['public', 'gm_only', 'self']) { ok(`gm rolls ${v}, gets it back`, (await roll('gm', 'Dalinar', v)).length === 1); ok(`player rolls ${v}, gets it back`, (await roll('kal', 'Kaladin', v)).length === 1); }
const seen = async (who) => (await as(who, `SELECT username||':'||visibility r FROM dice_rolls ORDER BY 1`)).map((x) => x.r).join(' ');
ok('player sees public rolls and their own', await seen('kal') === 'Dalinar:public Kaladin:gm_only Kaladin:public Kaladin:self', await seen('kal'));
ok('gm sees all but the player\'s self roll', await seen('gm') === 'Dalinar:gm_only Dalinar:public Dalinar:self Kaladin:gm_only Kaladin:public', await seen('gm'));
ok('nobody rolls as someone else', /row-level security/.test((await roll('kal', 'Dalinar', 'public')).error));
ok('player cannot clear history', (await as('kal', `DELETE FROM dice_rolls WHERE session_id='${sid}'`)).affected === 0);
ok('player cannot post as GM', /row-level security/.test((await as('kal', `INSERT INTO chat_messages (session_id,username,message,is_gm_announcement) VALUES ('${sid}','Kaladin','hi',true)`)).error));
ok('player can chat', (await as('kal', `INSERT INTO chat_messages (session_id,username,message) VALUES ('${sid}','Kaladin','hi') RETURNING id`)).length === 1);
ok('gm clears history', (await as('gm', `DELETE FROM dice_rolls WHERE session_id='${sid}'`)).affected === 5);
await as('gm', `UPDATE sessions SET current_gm_username=NULL WHERE id='${sid}'`);
await as('kal', `UPDATE sessions SET current_gm_username='Kaladin' WHERE id='${sid}'`);
ok('gm seat can change hands', (await as('kal', `SELECT private.is_gm('${sid}') g`))[0].g === true && (await as('gm', `SELECT private.is_gm('${sid}') g`))[0].g === false);

console.log('--- files');
const up = (who, b, n) => as(who, `INSERT INTO storage.objects (bucket_id,name) VALUES ('${b}','${n}')`);
ok('member uploads map', !(await up('kal', 'maps', `${sid}/a.webp`)).error);
ok('member uploads token', !(await up('kal', 'tokens', `characters/${sid}/a.webp`)).error);
ok('stranger cannot', /row-level/.test((await up('eve', 'maps', `${sid}/b.webp`)).error) && /row-level/.test((await up('eve', 'tokens', `npcs/${sid}/b.webp`)).error));
ok('anon cannot', /row-level/.test((await up(null, 'maps', `global/b.webp`)).error));
ok('library upload', !(await up('eve', 'maps', 'global/x.webp')).error);
ok('stranger cannot list or delete', (await as('eve', `SELECT 1 FROM storage.objects`)).length === 0 && (await as('eve', `DELETE FROM storage.objects`)).affected === 0);
ok('nobody deletes library files', (await as('kal', `DELETE FROM storage.objects WHERE name LIKE 'global/%'`)).affected === 0);
ok('nobody overwrites', (await as('kal', `UPDATE storage.objects SET name='x'`)).affected === 0);
ok('member deletes own file', (await as('kal', `DELETE FROM storage.objects WHERE name='${sid}/a.webp'`)).affected === 1);

console.log('--- leaving, and the way back');
await as('kal', `SELECT leave_table('${sid}','Dalinar')`);
ok('cannot remove another name', (await as('gm', `SELECT 1 FROM sessions`)).length === 1);
await as('kal', `SELECT leave_table('${sid}','Kaladin')`);
ok('after leaving, the table is out of reach', (await as('kal', `SELECT 1 FROM sessions`)).length === 0);
await run(`${ROOT}/rollback/022_members_only_tables.down.sql`);
ok('rollback opens everything again', (await as(null, `SELECT 1 FROM sessions`)).length === 2 && !(await up(null, 'maps', 'x/y.png')).error && (await as(null, `INSERT INTO sessions (code,name) VALUES ('CCCC-2222','x') RETURNING id`)).length === 1);
ok('and 022 can be applied again', await run(`${ROOT}/migrations/022_members_only_tables.sql`));
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
