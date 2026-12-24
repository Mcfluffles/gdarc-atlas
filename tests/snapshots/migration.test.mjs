import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseline, candidate } from '../../worker/candidate.mjs';
import { openStore } from '../../worker/store.mjs';
import { hash } from '../../scripts/atlas-data/source.mjs';
import { compatibility, hour, programFields, validateLayer, unpackLayer } from '../../src/utils/releases.js';
import { region, frozen } from './region.mjs';
import { daily } from './fixtures.mjs';

const base = baseline();
const key = await compatibility(base);

// Frozen 08E disk layout. Do not use the new writer to create the fixture.
function legacy(dir) {
  const db = new DatabaseSync(join(dir,key+'.sqlite'));
  db.exec(`CREATE TABLE files (digest TEXT PRIMARY KEY, body BLOB NOT NULL);
    CREATE TABLE releases (id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER, refs TEXT);
    CREATE TABLE control (id INTEGER PRIMARY KEY, value TEXT);`);
  const data = base.planets.map(p=>({...programFields(p), COGCObservedAt:new Date(frozen).toISOString(),
    FacilitiesObservedAt:new Date(frozen).toISOString()}));
  const bytes = Buffer.from(JSON.stringify({schema:1,key,layer:'planets',data}));
  const digest = hash(bytes);
  const refs = {gateways:null,planets:{digest,oldest:frozen,newest:frozen,fetched:frozen,validated:frozen},population:null};
  const jobs = { planets:{due:frozen+24*hour,hold:frozen+600000,outcome:'ok',checked:digest,success:frozen},
    population:{due:frozen+120000,outcome:'pending'},gateways:{due:frozen+60000,outcome:'pending'} };
  const control = {generation:7,refs,paused:true,jobs,next:frozen+300000,published:frozen};
  db.prepare('INSERT INTO files VALUES(?,?)').run(digest,bytes);
  db.prepare('INSERT INTO releases VALUES(?,?,?)').run(7,frozen,JSON.stringify(refs));
  db.prepare('INSERT INTO control VALUES(1,?)').run(JSON.stringify(control));
  db.close();
  return {digest,jobs};
}

test('08E SQLite opens in place, equal-time enrichment, restart, cached replay, rejection and reversible rollback',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'atlas-upgrade-'));
  const {digest,jobs} = legacy(dir);
  let now = frozen, store, calls = 0;
  async function restart() {
    store?.db.close();
    store = await openStore(dir,base,()=>now);
    await store.initialize();
  }
  t.after(()=>{ store.db.close(); rmSync(dir,{recursive:true,force:true}); });
  await restart();
  const rows = daily(base,'planets',frozen);
  const refresh = () => store.refresh('planets',{request:url=>{
    calls++;
    assert.match(String(url),/include_cogc_programs/);
    assert.match(String(url),/include_resources/);
    return Response.json(rows);
  }});
  const read = () => JSON.parse(store.file(store.manifest().layers.planets.digest));
  assert.equal(store.manifest().generation,7);
  assert.deepEqual(store.manifest().attempts,jobs);
  assert.equal(store.manifest().paused,true);
  assert.equal(await refresh(),'skipped');
  await store.command('resume');
  assert.equal(await refresh(),'skipped');
  assert.equal(calls,0);
  const old = read();
  assert.deepEqual(unpackLayer(old),old.data);
  now += 600000;
  assert.equal((await refresh()).outcome,'ok');
  assert.equal(calls,1);
  const enriched = read();
  assert.equal(store.manifest().generation,8);
  assert.equal(enriched.chambers.version,1);
  assert.equal(enriched.chambers.rows.length,rows.filter(p=>p.HasChamberOfCommerce).length);
  assert.ok(store.file(store.manifest().layers.planets.digest).length < 16*1024**2);
  // Strict older client consumes only data.
  assert.deepEqual(enriched.data,old.data);
  assert.equal(hash(store.file(digest)),digest);
  const p = rows.find(r=>r.NaturalId === 'AM-783b');
  const chamber = () => unpackLayer(read()).find(r=>r.PlanetId === p.PlanetId);
  const seen = chamber().UpkeepSeenAt;
  p.COGCUpkeeps.reverse();
  p.COGCPrograms.reverse();
  p.COGCUpkeeps[0].Contributors = ['private'];
  now += 600000;
  await restart();
  assert.equal((await refresh()).outcome,'ok');
  assert.equal(store.manifest().generation,8);
  assert.equal(chamber().UpkeepSeenAt,seen);
  p.COGCUpkeeps.forEach(r=>{r.DueDate=new Date(now+3*24*hour).toISOString();});
  p.CurrentCOGCProgram='INACTIVE';
  assert.equal((await refresh()).outcome,'ok');
  assert.equal(chamber().UpkeepSeenAt,now);
  const receipt = chamber().ChamberEvidence;
  assert.equal(receipt.seen,now);
  p.CurrentCOGCProgram = null;
  p.Timestamp = new Date(++now).toISOString();
  await refresh();
  await restart();
  assert.deepEqual(chamber().ChamberEvidence,receipt);
  assert.equal(chamber().UpkeepSeenAt,seen+600000);
  const generation = store.manifest().generation;
  p.CurrentCOGCProgram='ADVERTISING_CHEMISTRY';
  assert.equal((await refresh()).review.holds.summaryConflict,1);
  assert.equal(store.manifest().generation,generation);
  p.HasWarehouse=!p.HasWarehouse;
  assert.equal((await refresh()).outcome,'rejected');
  p.HasWarehouse=!p.HasWarehouse;
  for (const r of rows) delete r.COGCUpkeeps;
  assert.equal((await refresh()).outcome,'rejected');
  assert.equal(store.manifest().generation,generation);
  await store.command('rollback',7);
  assert.equal(store.manifest().paused,true);
  assert.equal(store.manifest().layers.planets.digest,digest);
  await restart();
  assert.deepEqual(read(),old);
  await store.command('rollback',generation);
  assert.deepEqual(chamber().ChamberEvidence,receipt);
});

test('full projection isolates malformed rows and rejects incompatible releases',()=>{
  const raw = region(base);
  const valid = raw.filter(r=>r.COGCUpkeeps.length);
  valid[0].COGCUpkeeps.pop();
  valid[1].COGCUpkeeps[0].UserName='private';
  const {data,review} = candidate('planets',raw,base,null,frozen);
  assert.equal(review.invalid,1);
  assert.deepEqual(data.find(p=>p.PlanetId===valid[0].PlanetId).COGCUpkeeps,[]);
  assert.doesNotMatch(JSON.stringify(data),/private/);
  const p = data.find(p=>p.COGCUpkeeps?.length);
  p.COGCUpkeeps[0].Votes=[];
  assert.throws(()=>validateLayer('planets',data,base,frozen));
  for (const r of valid) r.COGCUpkeeps.pop();
  assert.throws(()=>candidate('planets',raw,base,null,frozen));
  for (const chambers of [{version:2,rows:[]},{version:1,rows:[]}])
    assert.throws(()=>unpackLayer({layer:'planets',data:data.map(programFields),chambers}));
});
