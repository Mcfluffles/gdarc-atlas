// Pass an exported 08E source tree (see the 08F runbook). All I/O is local.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { baseline, candidate } from '../../worker/candidate.mjs';
import { openStore } from '../../worker/store.mjs';
import { session } from '../../src/utils/client.js';
import { resolveCogc, urgency } from '../../src/utils/snapshot.js';
import { packLayer, unpackLayer } from '../../src/utils/releases.js';
import { daily } from './fixtures.mjs';
import { frozen, region } from './region.mjs';

const legacy = path => import(pathToFileURL(resolve(process.argv[2],path)));
const oldStore = await legacy('worker/store.mjs');
const oldClient = await legacy('src/utils/client.js');
const oldResolver = await legacy('src/utils/snapshot.js');
const dir = mkdtempSync(join(tmpdir(),'atlas-versions-'));
const base = baseline();
const now = Date.now;
const request = globalThis.fetch;
let s;
async function open(version) {
  s?.db.close();
  s = await version(dir,base);
  await s.initialize();
}
async function browser(start,extension) {
  let result;
  const client = start(base,r=>{result=r;});
  await client.check();
  client.stop();
  assert.ok(result.planets && !result.offline);
  assert.equal(result.planets.data.some(p=>p.COGCUpkeeps),extension);
}
function coverage(label,data) {
  const chambers = data.filter(p=>p.HasChamberOfCommerce);
  const before = chambers.map(p=>oldResolver.resolveCogc(p,frozen)).filter(r=>r.status==='confirmed');
  const results = chambers.map(p=>resolveCogc(p,frozen));
  const after = results.filter(r=>r.eligible && r.program);
  const construction = list=>list.filter(r=>r.evidence.ProgramType==='ADVERTISING_CONSTRUCTION').length;
  console.log(label,{before:before.length,after:after.length,construction:[construction(before),construction(after)],
    upkeep:Object.fromEntries(urgency.map(k=>[k,results.filter(r=>r.upkeep===k).length]))});
}

try {
  Date.now = ()=>frozen;
  globalThis.fetch = async url => {
    const id = url.match(/^\/atlas-snapshots\/(manifest|[a-f0-9]{64})\.json$/)[1];
    return id === 'manifest' ? Response.json(s.manifest()) :
      new Response(s.file(id),{headers:{'Content-Type':'application/json'}});
  };
  const rows = daily(base,'planets',frozen);
  const refresh = ()=>s.refresh('planets',{request:()=>Response.json(rows)});
  await open(oldStore.openStore);
  assert.equal((await refresh()).outcome,'ok');
  const old = s.manifest();
  await open(openStore);
  assert.deepEqual(s.manifest(),old);
  await browser(session,false);
  const {review} = await refresh();
  const enriched = s.manifest();
  assert.equal(enriched.generation,old.generation+1);
  const bytes = s.file(enriched.layers.planets.digest);
  console.log('Full bill layer',bytes.length,review);
  coverage('Bundled',base.planets);
  coverage('All bills due soon',unpackLayer(JSON.parse(bytes)));
  const sample = candidate('planets',region(base),base,null,frozen);
  console.log('Regional bytes',JSON.stringify(packLayer(old.key,'planets',sample.data)).length,sample.review);
  coverage('Regional',sample.data);
  await browser(oldClient.session,false);
  await open(oldStore.openStore);
  assert.deepEqual(s.manifest(),enriched);
  await browser(session,true);
  await s.command('rollback',old.generation);
  await open(openStore);
  assert.equal(s.manifest().layers.planets.digest,old.layers.planets.digest);
  assert.ok(s.manifest().paused);
  await browser(session,false);
  console.log('Mixed readers, worker restart and rollback passed');
} finally {
  Date.now = now;
  globalThis.fetch = request;
  s?.db.close();
  rmSync(dir,{recursive:true,force:true});
}
