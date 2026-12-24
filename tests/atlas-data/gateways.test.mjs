import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gatewayNetwork, condition } from '../../src/utils/gateways.js';
import { project, applyGateway } from '../../scripts/atlas-data/gateways.mjs';
import { baseline, readBaseline } from '../../scripts/atlas-data/baseline.mjs';
import { hash } from '../../scripts/atlas-data/source.mjs';

const { data } = readBaseline('.', false);
const fixture = () => JSON.parse(readFileSync('tests/atlas-data/prelink.json'));
const resolve = rows => gatewayNetwork(rows, data.systems, data.planets);
const direct = (a, b) => Object.assign(a, { LinkStatus: 'ESTABLISHED', OutgoingLink: b.GatewayId, IncomingLinks: [b.GatewayId] });

test('real parent IDs, co-location and synthetic partial activation, reciprocity and unlink', () => {
  const rows = fixture();
  const [ether, construction, a, back, b] = rows;
  const before = resolve(rows);
  for (const [end, code] of [[a, 'UV-351'], [b, 'HM-301']]) {
    const id = data.systems.find(s => s.NaturalId === code).SystemId;
    assert.equal(before.byId.get(end.GatewayId).planet.SystemId, id);
    assert.equal(before.bySystem.get(id).length, 2);
  }
  assert.deepEqual(before.pairs[0].links.map(g => g.GatewayId), [ether.GatewayId, back.GatewayId]);
  direct(a, b);
  assert.equal(resolve(rows).counts.pairs, 1);
  direct(b, a);
  const after = resolve(rows);
  assert.deepEqual(after.counts, { ...before.counts, directions: 4, pairs: 2, unlinked: 1 });
  assert.equal(after.byId.get(construction.GatewayId).OperationalState, 'UNDER_CONSTRUCTION');
  assert.deepEqual(resolve([...rows].reverse()).pairs, after.pairs);
  Object.assign(a, fixture()[2]);
  Object.assign(b, fixture()[4]);
  assert.deepEqual(resolve(rows).pairs, before.pairs);
});

test('missing incoming is optional, an explicit contradiction blocks both directions', () => {
  const rows = fixture();
  const [a, , , b] = rows;
  delete b.IncomingLinks;
  a.OperationalState = 'UPKEEP_MISSING';
  assert.equal(resolve(rows).counts.impairedPairs, 1);
  b.IncomingLinks = [];
  assert.equal(resolve(rows).counts.pairs, 0);
  for (const patch of [{ OutgoingLink: a.GatewayId }, { OutgoingLink: 'missing' },
    { LinkStatus: 'FUTURE' }, { OutgoingLink: null }]) {
    const copy = fixture();
    Object.assign(copy[0], patch);
    assert.equal(resolve(copy).counts.pairs, 0);
    assert.ok(resolve(copy).anomalies.length);
  }
  assert.equal(condition('FUTURE'), 'Unknown condition');
});

test('parallel pairs keep independent IDs and same-system pairs retain details', () => {
  const rows = fixture();
  const [a, , , b] = rows;
  const c = { ...a, GatewayId: 'c', NaturalId: 'third' };
  const d = { ...b, GatewayId: 'd', NaturalId: 'fourth' };
  direct(c, d);
  direct(d, c);
  rows.push(c, d);
  assert.deepEqual(resolve(rows).pairs.map(p => p.offset), [0, 1]);
  d.LocationNaturalId = 'UV-351';
  assert.equal(resolve(rows).pairs.filter(p => p.sourceSysId === p.targetSysId).length, 1);
});

test('reader accepts the reviewed layer, projection replays and rejects compromised input', () => {
  baseline(data);
  const rows = fixture(), input = { ...data, gateways: rows };
  const prepare = rows => project(input, rows, rows[0]?.RetrievedAt || fixture()[0].RetrievedAt);
  const output = prepare(rows).output;
  assert.deepEqual(output, prepare([...rows].reverse()).output);
  assert.deepEqual(output, prepare(rows.map(g => ({ ...g, UpkeepContractors: ['secret'] }))).output);
  for (const change of [
    r => r.pop(), r => r.push(r[0]), r => r.splice(0), r => r[0].LocationNaturalId = 'Katoa',
    r => r[0].Name = '', r => r[0].Timestamp = '2001-02-01T00:00:00Z', r => r[0].MaxShipVolume = -1
  ]) {
    const copy = fixture();
    change(copy);
    assert.throws(() => prepare(copy));
  }
});

test('single-file apply rejects stale approval and staged tampering and preserves original on write failure', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'old.json'), candidate = join(dir, 'gateways.json');
  const plan = { previousHash: hash('old'), outputHash: hash('[1]') };
  const bytes = JSON.stringify(plan, null, 2) + '\n';
  writeFileSync(join(dir, 'plan.json'), bytes);
  writeFileSync(path, 'old');
  writeFileSync(candidate, 'tampered');
  assert.throws(() => applyGateway(path, dir, 'stale', plan), /Stale/);
  assert.throws(() => applyGateway(path, dir, hash(bytes), plan), /digest/);
  writeFileSync(candidate, '[1]');
  assert.throws(() => applyGateway(path, dir, hash(bytes), plan, () => { throw Error('move failed'); }), /move failed/);
  assert.equal(readFileSync(path, 'utf8'), 'old');
  assert.equal(readFileSync(join(dir, 'previous.json'), 'utf8'), 'old');
});
