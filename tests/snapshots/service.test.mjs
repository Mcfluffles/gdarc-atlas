import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseline, candidate } from '../../worker/candidate.mjs';
import { openStore } from '../../worker/store.mjs';
import { listener } from '../../worker/server.mjs';
import { session } from '../../src/utils/client.js';
import { jumpGraph, compareJumps } from '../../src/utils/routes.js';
import { gatewayNetwork } from '../../src/utils/gateways.js';
import { hour } from '../../src/utils/releases.js';
import { readFileSync } from 'node:fs';
import { gateways, daily, instant } from './fixtures.mjs';

const base = baseline();
const graph = JSON.parse(readFileSync('public/graph_data.json'));
const id = code => base.systems.find(s => s.NaturalId === code).SystemId;
async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(),'atlas-test-'));
  const ctx = { now:instant };
  ctx.open = async () => {
    const store = await openStore(dir,base,()=>ctx.now);
    await store.initialize();
    ctx.store = store;
    return store;
  };
  await ctx.open();
  ctx.run = (phase,opts={}) => ctx.store.refresh('gateways',{
    request:async () => Response.json(gateways(base,ctx.now,phase)), ...opts
  });
  t.after(() => {
    ctx.store.db.close();
    rmSync(dir,{recursive:true,force:true});
  });
  return ctx;
}

test('due times, cross-process writer lock, cache holds, dry run and restart',async t => {
  const c = await setup(t), s = c.store;
  assert.equal(s.due(),'gateways');
  assert.equal((await c.run('active',{dry:true})).outcome,'ok');
  assert.equal(s.manifest().generation,1);
  let release;
  const first = c.run('unlink',{request:()=>new Promise(resolve => { release = resolve; })});
  assert.equal(await c.run('active'),'busy');
  const second = await openStore(join(s.db.location(), '..'),base,()=>c.now);
  assert.equal(await second.command('pause'),'busy');
  second.db.close();
  release(Response.json(gateways(base,c.now,'unlink'),{headers:{'Cache-Control':'public,max-age=7200'}}));
  await first;
  const due = s.manifest().attempts.gateways.due;
  assert.equal(due,instant+2*hour);
  assert.equal(s.due(),undefined);
  c.now += hour;
  assert.equal(s.due(),'planets');
  assert.equal(await c.run('active'),'skipped');
  s.db.close();
  assert.equal((await c.open()).manifest().attempts.gateways.due,due);
});

test('bounded retries, invalid transport and preserved known-good bytes',async t => {
  const c = await setup(t), s = c.store;
  await c.run('active');
  const original = s.manifest();
  let calls = 0;
  for (const request of [
    () => new Response('broken',{headers:{'content-type':'application/json'}}),
    () => new Response('html'),
    () => { calls++; throw new DOMException('timeout','TimeoutError'); },
    () => { calls++; return new Response('',{status:503}); },
    () => Response.json(gateways(base,c.now,'active'),{headers:{age:'999999'}}),
    () => new Response('',{status:429,headers:{'retry-after':'9000'}})
  ]) {
    assert.equal((await c.run('active',{request,sleep:async()=>{}})).outcome,'rejected');
    assert.deepEqual(s.manifest().layers,original.layers);
  }
  assert.equal(calls,6);
  assert.equal(s.manifest().attempts.gateways.due,c.now+9000000);
});

test('real graph activation, failure, no-op, rollback pause, retention and corrupted release recovery',async t => {
  const c = await setup(t), s = c.store;
  const check = (jumps, count) => {
    const rows = JSON.parse(s.file(s.manifest().layers.gateways.digest)).data;
    const net = gatewayNetwork(rows,base.systems,base.planets);
    assert.equal(net.pairs.length,count);
    const route = code => compareJumps(jumpGraph(graph,net),id('UV-351'),id(code),true);
    assert.equal(route('KW-688').savings,3);
    assert.equal(route('HM-301').conventional.total,6);
    assert.equal(route('HM-301').assisted.total,jumps);
  };
  await c.run('unlink');
  check(6,19);
  const known = s.manifest().generation;
  const original = gateways(base,c.now,'unlink');
  c.now++;
  await c.run('unlink',{request:()=>Response.json(original)});
  assert.equal(s.manifest().generation,known);
  assert.equal(s.manifest().attempts.gateways.success,c.now);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM files').get().n,1);
  await assert.rejects(c.run('active',{beforePublish(){throw Error('interrupted');}}));
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM files').get().n,1);
  check(6,19);
  await c.run('active');
  check(1,20);
  c.now++;
  await c.run('upkeep');
  check(6,20);
  c.now++;
  await c.run('unlink');
  check(6,19);
  assert.equal((await c.run('broken')).outcome,'rejected');
  check(6,19);
  c.now++;
  await c.run('active');
  check(1,20);
  await s.command('rollback',known);
  check(6,19);
  s.db.close();
  const next = await c.open();
  assert.equal(await c.run('active'),'skipped');
  await next.command('resume');
  c.now += 2*hour;
  await c.run('active');
  assert.equal(next.status().retained.length,3);
  next.db.prepare('UPDATE files SET body=? WHERE digest=?').run(Buffer.from('damage'),next.manifest().layers.gateways.digest);
  next.db.close();
  const recovered = await c.open();
  assert.ok(recovered.manifest().paused);
  assert.equal(recovered.manifest().layers.gateways.digest,safeDigest(recovered));
  await recovered.command('reset');
  assert.equal(recovered.manifest().layers.gateways,null);
  function safeDigest(store) {
    const id = store.status().retained[1].id;
    return JSON.parse(store.db.prepare('SELECT refs FROM releases WHERE id=?').get(id).refs).gateways.digest;
  }
});

test('strict joins, no installation loss, future, conflict, explicit suspension and schema guards',() => {
  for (const mutate of [
    rows=>rows.pop(), rows=>rows.push(rows[0]), rows=>{rows[0].LocationNaturalId='bad';},
    rows=>{rows[0].Timestamp=new Date(instant+1).toISOString();},
    rows=>{rows[0].Timestamp='2020-01-01T00:00:00Z';},
    rows=>{delete rows[0].OperationalState;}, rows=>{rows[0].MaxShipVolume=Infinity;}
  ]) {
    const rows = gateways(base,instant,'active');
    mutate(rows);
    assert.throws(()=>candidate('gateways',rows,base,null,instant));
  }
  const rows = gateways(base,instant,'active');
  Object.assign(rows.find(g=>g.NaturalId==='GTW-CJE-088'),{OperationalState:'SUSPENDED',Contractor:'secret'});
  const {data} = candidate('gateways',rows,base,null,instant);
  assert.equal(JSON.stringify(data).includes('secret'),false);
  assert.equal(jumpGraph(graph,gatewayNetwork(data,base.systems,base.planets)).eligible,18);
});

test('daily allowlists, independent refresh failures, missing reports, older observations',async t => {
  const c = await setup(t), s = c.store;
  const planets = daily(base,'planets',instant);
  Object.assign(planets[0],{Name:'renamed',Gravity:999,COGCVotes:['private'],HasWarehouse:!planets[0].HasWarehouse});
  planets[1].Timestamp='2020-01-01T00:00:00Z';
  const {data,review} = candidate('planets',planets,base,null,instant);
  assert.equal(review.renames,1);
  assert.equal(review.held,1);
  assert.equal(data[1].COGCObservedAt,base.planets[1].COGCObservedAt);
  assert.equal(data[0].HasWarehouse,planets[0].HasWarehouse);
  for (const field of ['Gravity','Name','COGCVotes','Resources','BuildRequirements']) assert.ok(!(field in data[0]));
  delete planets[0].HasWarehouse;
  assert.throws(()=>candidate('planets',planets,base,null,instant));
  const population = daily(base,'population',instant);
  const first = population.find(r=>r.PopulationReports.length);
  first.PopulationReports[0].ReportTimestamp='2020-01-01T00:00:00Z';
  const result = candidate('population',population,base,null,instant);
  assert.deepEqual(result.data[first.NaturalId],base.population[first.NaturalId]);
  assert.equal(result.review.held,1);
  for (const r of population.slice(0,1000)) r.PopulationReports=[];
  assert.throws(()=>candidate('population',population,base,null,instant));
  await s.refresh('population',{request:()=>Response.json(population.slice(1))});
  await c.run('active');
  assert.equal(s.manifest().attempts.population.outcome,'rejected');
  assert.ok(s.manifest().layers.gateways);
});

test('worker HTTP and browser session verify complete generations, deduplicate, retain and recover',async t => {
  const c = await setup(t), s = c.store;
  const server = listener(s);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const real = global.fetch;
  t.after(()=>server.close());
  t.mock.method(Date,'now',()=>c.now);
  await c.run('active');
  const generation = s.manifest().generation;
  assert.equal((await real(origin+'/health')).status,200);
  for (const path of ['/status','/pause','/atlas-snapshots/refresh','/atlas-snapshots/invalid.json']) {
    assert.equal((await real(origin+path)).status,404);
  }
  const url = '/atlas-snapshots/manifest.json';
  assert.equal((await real(origin+url,{method:'POST'})).status,405);
  let change,downloads=0,checks=0,corrupt=false,received;
  t.mock.method(global,'fetch',async (path,opts)=>{
    const response = await real(origin+path,opts);
    if (path === url) {
      checks++;
      assert.equal(response.headers.get('cache-control'),'no-store');
      const m = await response.json();
      change?.(m);
      return Response.json(m);
    }
    downloads++;
    assert.match(response.headers.get('cache-control'),/immutable/);
    return corrupt ? Response.json({}) : response;
  });
  const browser = session(base,next=>{ received=next; });
  await Promise.all([browser.check(),browser.check()]);
  assert.equal(checks,1);
  assert.equal(received.gateways.network.pairs.length,20);
  const previous = received.gateways;
  await browser.check();
  assert.equal(downloads,1);
  for (const patch of [m=>{m.schema++;},m=>{m.key='different';},m=>{m.issued-=hour;},
    m=>{m.layers.gateways.path='/not-allowed';},m=>{m.layers.gateways.digest='../unsafe';}]) {
    change = patch;
    await browser.check();
    assert.ok(received.offline);
    assert.equal(received.gateways,previous);
  }
  assert.equal(downloads,1);
  change=null;
  c.now++;
  await c.run('unlink');
  await s.refresh('planets',{request:()=>Response.json(daily(base,'planets',c.now))});
  corrupt=true;
  await browser.check();
  assert.equal(received.gateways,previous);
  assert.equal(received.planets,undefined);
  corrupt=false;
  await browser.check();
  assert.equal(received.gateways.network.pairs.length,19);
  assert.ok(received.planets);
  await s.command('rollback',generation);
  await browser.check();
  assert.equal(received.gateways.network.pairs.length,20);
  assert.equal(received.planets,undefined);
  browser.stop();
});

test('due-only scheduler staggers work and does not replay a backlog', async t => {
  const c = await setup(t), s = c.store;
  const tick = async () => {
    const key = s.due();
    if (!key) return;
    const result = await s.refresh(key,{scheduled:true,request:async url=>{
      assert.equal(new URL(url).origin,'https://api.fnar.net');
      return Response.json(key === 'gateways' ? gateways(base,c.now,'active') : daily(base,key,c.now));
    }});
    assert.equal(result.outcome,'ok');
    return key;
  };
  assert.equal(await tick(),'gateways');
  assert.equal(await tick(),undefined);
  c.now+=10*60000;
  assert.equal(await tick(),'planets');
  c.now+=20*60000;
  assert.equal(await tick(),'population');
  c.now+=30*60000;
  assert.equal(await tick(),'gateways');
  c.now+=24*hour;
  assert.equal(await tick(),'gateways');
  assert.equal(await tick(),undefined);
  assert.equal(s.manifest().attempts.gateways.due,c.now+hour);
});

test('failed manifest write rolls back staged content and preserves the visible head',async t => {
  const c = await setup(t), s = c.store;
  await c.run('unlink');
  const head = s.manifest();
  s.db.exec("CREATE TRIGGER failure BEFORE INSERT ON control BEGIN SELECT RAISE(ABORT, 'write failed'); END;");
  c.now++;
  await assert.rejects(c.run('active'),/write failed/);
  assert.equal(s.manifest().generation,head.generation);
  assert.deepEqual(s.manifest().layers,head.layers);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM files').get().n,1);
});
