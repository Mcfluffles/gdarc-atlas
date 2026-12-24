// Run against local containers only.
import assert from 'node:assert/strict';
import { hash } from '../../scripts/atlas-data/source.mjs';
const [port,mode] = process.argv.slice(2);
assert(/^\d+$/.test(port) && ['disabled','enabled','unavailable'].includes(mode));
const get = (path,method='GET')=>fetch('http://127.0.0.1:'+port+path,{method,redirect:'error'});
const root='/atlas-snapshots/';
assert.equal((await get('/')).status,200);
assert.equal((await get('/gateways.json','HEAD')).headers.has('x-atlas-snapshots'),mode!=='disabled');
for (const method of ['POST','DELETE','PUT','PATCH']) assert.equal((await get(root+'manifest.json',method)).status,405);
for (const path of ['health','refresh','rollback','status','private.sqlite','x.json','manifest.json/extra']) {
  const response=await get(root+path);
  assert.equal(response.status,404);
  assert.deepEqual(await response.json(),{});
}
const manifest=await get(root+'manifest.json');
if (mode==='enabled') {
  assert.equal(manifest.status,200);
  assert.equal(manifest.headers.get('cache-control'),'no-store');
  const m = await manifest.json();
  assert(Object.values(m.layers).some(Boolean));
  for (const ref of Object.values(m.layers).filter(Boolean)) {
    assert.match(ref.digest,/^[a-f0-9]{64}$/);
    const response=await get(root+ref.digest+'.json');
    assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control'),/immutable/);
    assert.equal(hash(Buffer.from(await response.arrayBuffer())),ref.digest);
  }
} else {
  assert.equal(manifest.status,mode==='disabled'?404:503);
  assert.deepEqual(await manifest.json(),{});
}
console.log(mode,'passed');
