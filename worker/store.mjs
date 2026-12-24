import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { hash } from '../scripts/atlas-data/source.mjs';
import { packLayer, unpackLayer, layers, hour, cadence, compatibility, requireValid, validateLayer } from '../src/utils/releases.js';
import { candidate, download } from './candidate.mjs';

const minute = 60000;
const stagger = { gateways:0, planets:10*minute, population:30*minute };
const empty = () => Object.fromEntries(layers.map(key => [key,null]));

export async function openStore(dir, base, clock = Date.now) {
  const key = await compatibility(base);
  mkdirSync(dir, { recursive:true });
  // Rolling deployments never write another baseline's history.
  const db = new DatabaseSync(join(dir,key + '.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS files (digest TEXT PRIMARY KEY, body BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS releases (id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER, refs TEXT);
    CREATE TABLE IF NOT EXISTS control (id INTEGER PRIMARY KEY, value TEXT);`);
  const get = sql => db.prepare(sql);
  const state = () => JSON.parse(get('SELECT value FROM control WHERE id=1').get()?.value || 'null');
  const save = s => get('INSERT OR REPLACE INTO control VALUES(1,?)').run(JSON.stringify(s));
  const history = () => get('SELECT * FROM releases ORDER BY id DESC').all();
  const file = id => {
    const bytes = get('SELECT body FROM files WHERE digest=?').get(id)?.body;
    requireValid(bytes && hash(bytes) === id);
    return Buffer.from(bytes);
  };
  function readLayer(name, ref) {
    const payload = JSON.parse(file(ref.digest));
    requireValid(payload.schema === 1 && payload.key === key && payload.layer === name);
    const data = unpackLayer(payload);
    const { oldest,newest } = validateLayer(name,data,base,ref.fetched);
    requireValid(ref.oldest === oldest && ref.newest === newest && newest <= ref.fetched &&
      ref.fetched <= ref.validated && ref.validated <= clock());
    return data;
  }
  function verified(row) {
    const refs = JSON.parse(row.refs);
    for (const name of layers) if (refs[name] !== null) readLayer(name,refs[name]);
    return refs;
  }
  function publish(s, refs) {
    s.published = clock();
    s.generation = Number(get('INSERT INTO releases(created,refs) VALUES(?,?)').run(s.published,JSON.stringify(refs)).lastInsertRowid);
    s.refs = refs;
    get('DELETE FROM releases WHERE created < ? AND id NOT IN (SELECT id FROM releases ORDER BY id DESC LIMIT 3)').run(clock()-hour);
    const keep = new Set(history().flatMap(r => Object.values(JSON.parse(r.refs)).map(v => v?.digest)));
    for (const {digest} of get('SELECT digest FROM files').all()) {
      if (!keep.has(digest)) get('DELETE FROM files WHERE digest=?').run(digest);
    }
  }
  let busy = false;
  async function write(fn) {
    if (busy) return 'busy';
    try { db.exec('BEGIN IMMEDIATE'); } catch (e) {
      if (e.errcode === 5) return 'busy';
      throw e;
    }
    busy = true;
    try {
      const result = await fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw e;
    } finally { busy = false; }
  }
  function manifest() {
    const s = state();
    return { schema:1, key, generation:s.generation, published:s.published, paused:s.paused,
      issued:clock(), layers:s.refs, attempts:s.jobs };
  }
  async function initialize() {
    return write(() => {
      let s;
      try { s = state(); } catch { /* damaged control record */ }
      const rows = history();
      const valid = [];
      for (const row of rows) {
        try { valid.push({id:row.id, refs:verified(row)}); }
        catch { get('DELETE FROM releases WHERE id=?').run(row.id); }
      }
      if (s && valid[0]?.id === s.generation && JSON.stringify(s.refs) === JSON.stringify(valid[0].refs) &&
          layers.every(k => Number.isSafeInteger(s.jobs?.[k]?.due))) return;
      const jobs = Object.fromEntries(layers.map(k => [k,{ due:clock()+stagger[k], outcome:'pending' }]));
      s = { paused:rows.length > 0 || !!s, jobs };
      publish(s,valid[0]?.refs || empty());
      save(s);
    });
  }

  async function command(action, id) {
    return write(() => {
      const s = state();
      if (action === 'rollback' || action === 'reset') {
        const refs = action === 'reset' ? empty() : verified(history().find(r => r.id === Number(id)));
        publish(s,refs);
        for (const k of layers) s.jobs[k].outcome = 'rollback';
      } else requireValid(['pause','resume'].includes(action));
      s.paused = action !== 'resume';
      save(s);
    });
  }
  async function refresh(name, { scheduled=false, dry=false, request, sleep, beforePublish } = {}) {
    requireValid(layers.includes(name));
    return write(async () => {
      const s = state(), job = s.jobs[name], start = clock();
      if ((!dry && s.paused) || (scheduled && (start < job.due || start < s.next)) || start < job.hold) return 'skipped';
      let result, fetched;
      try {
        const rows = await download(name,job,clock,request,sleep);
        fetched = clock();
        result = candidate(name,rows,base,s.refs[name] && readLayer(name,s.refs[name]),fetched);
      } catch {
        // Never include response bodies, raw records or importer exceptions in status.
        job.outcome = 'rejected';
      }
      job.attempt = start;
      s.next = clock() + 5*minute;
      job.due = Math.max(clock()+cadence[name],job.hold || 0);
      if (result) {
        const {data, oldest, newest, review} = result;
        const bytes = Buffer.from(JSON.stringify(packLayer(key,name,data)));
        requireValid(bytes.length <= 16*1024**2);
        const digest = hash(bytes);
        const ref = {digest,oldest,newest,fetched,validated:clock()};
        job.outcome = 'ok';
        job.review = review;
        if (!dry && digest !== s.refs[name]?.digest) {
          get('INSERT OR IGNORE INTO files VALUES(?,?)').run(digest,bytes);
          readLayer(name,ref);
          beforePublish?.();
          publish(s,{...s.refs,[name]:ref});
        }
        job.success = fetched;
        job.checked = digest;
      }
      if (!dry) save(s);
      return { outcome:job.outcome, review:result?.review };
    });
  }
  function due() {
    const s = state();
    if (!s || s.paused || clock() < s.next) return;
    return layers.filter(k => clock() >= s.jobs[k].due).sort((a,b) => s.jobs[a].due-s.jobs[b].due)[0];
  }
  return { db, initialize, command, refresh, manifest, file, due,
    status:() => ({ ...manifest(), retained:history().map(r => ({id:r.id, created:r.created})) }) };
}
