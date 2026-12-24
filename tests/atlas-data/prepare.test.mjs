import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseline } from '../../scripts/atlas-data/baseline.mjs';
import { normalize } from '../../scripts/atlas-data/normalize.mjs';
import { convert, targets, workforce } from '../../scripts/atlas-data/convert.mjs';
import { checkBaseline, reviewPath, verified, replace } from '../../scripts/atlas-data/prepare.mjs';
import { hash } from '../../scripts/atlas-data/source.mjs';
import { determinePlanetTier } from '../../src/utils/planetTier.js';
import { formerNames, freshness, nameRank, resolveCogc, matchesCogc, staleAfter } from '../../src/utils/snapshot.js';

const read = name => JSON.parse(readFileSync('tests/atlas-data/' + name + '.json'));
const now = Date.parse('2026-12-24T04:25:00Z');
async function fixture(data = read('baseline')) {
  const input = read('sample');
  const { state } = await normalize(k => input[k], baseline(data), now, false);
  return { data, state };
}

test('repeat conversion, tier parity, no private evidence or changes to held inputs', async () => {
  const { data, state } = await fixture();
  const prior = structuredClone(data);
  const { output, summary } = convert(data, state, now);
  assert.deepEqual(data, prior);
  assert.deepEqual(Object.keys(output), Object.keys(targets));
  assert.equal(JSON.stringify(convert(data, state, now)), JSON.stringify({ output, summary }));
  assert.deepEqual(output.systems.map(s => s.Connections), prior.systems.map(s => s.Connections));
  for (const [i, p] of output.planets.entries()) {
    assert.deepEqual(p.Resources, data.planets[i].Resources);
    assert.deepEqual(p.BuildRequirements, data.planets[i].BuildRequirements);
    assert.equal(determinePlanetTier(p.BuildRequirements), determinePlanetTier(data.planets[i].BuildRequirements));
  }
  assert.doesNotMatch(JSON.stringify(output), /COGCVotes|Namer|NamingData|UserNameSubmitted|AverageHappiness|ActiveIntervals/);
  const again = await fixture({ ...data, ...output });
  assert.deepEqual(convert(again.data, again.state, now).output, output);
});

test('fail closed on identity, topology, measurements, missing requirements and broken material joins', async () => {
  const { data, state } = await fixture();
  for (const change of [
    x => x.planets.values().next().value.SystemId = 'wrong',
    x => x.systems.values().next().value.NaturalId = 'XX-000',
    x => x.systems.values().next().value.Connections.push({ ConnectingId: 'extra' }),
    x => x.materials.values().next().value.Ticker = 'NEW',
    x => x.stars.values().next().value.Mass *= 2,
    x => x.planets.delete('p0')
  ]) {
    const changed = structuredClone(state);
    change(changed);
    assert.throws(() => convert(data, changed, now), String(change));
  }
  data.planets[0].BuildRequirements[0].MaterialTicker = 'wrong';
  assert.throws(() => baseline(data), /material/);
  delete data.planets[0].BuildRequirements;
  assert.throws(() => baseline(data), /array/);
  data.planets[0].BuildRequirements = [];
  const empty = await fixture(data);
  assert.deepEqual(convert(data, empty.state, now).output.planets[0].BuildRequirements, []);
});

test('retain newer, same-time conflicting and absent reports, distinguish zero, stale and unknown', async () => {
  const { data, state } = await fixture();
  const worlds = baseline(data).planetCodes;
  const row = state.population.values().next().value;
  const code = row.PlanetNaturalId;
  const reports = new Map([[code, row]]);
  const value = workforce({}, reports, worlds, now, [])[code];
  for (const delta of [0, 100]) {
    const prior = { ...value, Timestamp: value.Timestamp + delta, ExplorersGrace: !value.ExplorersGrace };
    const holds = [];
    assert.equal(workforce({ [code]: prior }, reports, worlds, now, holds)[code], prior);
    assert.equal(holds.length, 1);
    assert.equal(workforce({ [code]: prior }, new Map(), worlds, now, [])[code], prior);
  }
  assert.equal(freshness(null, now), 'Unknown');
  assert.equal(freshness({ Timestamp: now - staleAfter, Population: 0 }, now), 'Recent');
  assert.equal(freshness({ Timestamp: now - staleAfter - 1 }, now), 'Stale');
});

test('aliases are deduplicated per identity and ranked below names and codes', () => {
  assert.deepEqual(formerNames({ Aliases: [' Free ', 'FREE', 'frion', 'TD-260'] }, 'TD-260', 'Frion', 'Free'), [' Free ']);
  assert.equal(nameRank('Free', 'A', [], 'free'), 0);
  assert.equal(nameRank('A', 'Free', [], 'free'), 1);
  assert.equal(nameRank('B', 'Frion', ['Free'], 'free'), 2);
});

test('half-open UTC evidence is independent of order, duplicates and list position', () => {
  const active = Object.freeze({ StartEpochMs: now, EndEpochMs: now + 500, ProgramType: 'A' });
  const future = { ...active, StartEpochMs: now + 500, EndEpochMs: now + 800, ProgramType: 'B' };
  const row = { HasChamberOfCommerce: true, CurrentCOGCProgram: 'A',
    CurrentCOGCProgramEndTime: new Date(now + 500).toISOString(), COGCPrograms: Object.freeze([future, active, active]) };
  assert.ok(matchesCogc(row, 'A', now));
  assert.equal(resolveCogc(row, now - 1).status, 'scheduled');
  assert.equal(resolveCogc(row, now + 500).status, 'selected');
  assert.equal(resolveCogc(row, now + 800).status, 'expired');
  assert.equal(resolveCogc({ HasChamberOfCommerce:true, COGCPrograms: [future] }, now).status, 'scheduled');
  assert.equal(resolveCogc({ COGCPrograms: [active] }, now).status, 'absent');
  const none = { ...row, CurrentCOGCProgram: null, CurrentCOGCProgramEndTime: '0001-01-01T00:00:00' };
  assert.equal(resolveCogc({ ...none, COGCPrograms: [] }, now).status, 'unknown');
  assert.ok(matchesCogc({ ...none, COGCPrograms: [{ ...active, ProgramType: null }] }, null, now));
  for (const patch of [ { CurrentCOGCProgram: 'B' }, { CurrentCOGCProgramEndTime: new Date(now + 501).toISOString() },
    { COGCPrograms: [active, { ...active, StartEpochMs: now - 1 }] }]) {
    const world = { ...row, ...patch };
    assert.equal(resolveCogc(world, now).status, 'uncertain');
    assert.ok(matchesCogc(world, 'ALL', now));
    for (const value of ['A', 'B', null]) assert.ok(!matchesCogc(world, value, now));
  }
});

test('reject stale and synthetic evidence, escapes, links and digest edits, recover failed write', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.atlas-review'));
  const stage = reviewPath(dir, '.atlas-review/run');
  mkdirSync(stage);
  assert.throws(() => reviewPath(dir, '.atlas-review/../public'));
  const base = { synthetic: false, revision: 'a', files: {} };
  for (const patch of [{ revision: 'b' }, { files: { changed: true } }, { synthetic: true }]) {
    assert.throws(() => checkBaseline(base, { ...base, ...patch }));
  }
  const digests = {};
  for (const file of Object.values(targets)) {
    writeFileSync(join(dir, file), 'original');
    digests['public/' + file] = hash('original');
    writeFileSync(join(stage, file), '[]');
  }
  symlinkSync(join(stage, targets.stars), join(stage, 'link'));
  assert.throws(() => verified(join(stage, 'link'), hash('[]')), /unsafe/);
  assert.throws(() => verified(join(stage, targets.stars), hash('{}')), /digest/);
  let writes = 0;
  assert.throws(() => replace(dir, stage, digests, (a, b) => {
    if (++writes === 3) throw Error('injected');
    renameSync(a, b);
  }), /injected/);
  for (const file of Object.values(targets)) assert.equal(readFileSync(join(dir, file), 'utf8'), 'original');
});

test('an actual sample inspection cannot be promoted, even after editing scope', async t => {
  const { inspect } = await import('../../scripts/atlas-data/inspect.mjs');
  const { evidence } = await import('../../scripts/atlas-data/prepare.mjs');
  const root = mkdtempSync(join(tmpdir(), 'atlas-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = await inspect(['--fixture', 'tests/atlas-data/sample.json', '--as-of', new Date(now).toISOString(),
    '--out', '.atlas-review/sample'], { root });
  assert.throws(() => evidence(dir), /digest/);
  const path = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(path));
  writeFileSync(path, JSON.stringify({ ...manifest, scope: 'live dry run' }));
  assert.throws(() => evidence(dir), /digest/);
});

test('protected layers still match the reviewed pre-refresh digests', () => {
  const { baseline, svgHash } = JSON.parse(readFileSync('docs/atlas-08b/provenance.json'));
  for (const [path, digest] of Object.entries(baseline.files)) {
    if (path === 'public/gateways.json') {
      const review = JSON.parse(readFileSync('docs/atlas-08c/provenance.json'));
      assert.equal(review.original08BHash, digest);
      assert.equal(hash(readFileSync(path)), review.outputHash);
      continue;
    }
    if (!Object.values(targets).some(name => path === 'public/' + name)) assert.equal(hash(readFileSync(path)), digest, path);
  }
  assert.equal(hash(readFileSync('public/PrUn_universe_map_normalized.svg')), svgHash);
});

test('Gallus schedule is neither a verified operation nor a competing report', () => {
  const start = Date.parse('2026-12-18T22:08:37.842Z'), end = Date.parse('2026-12-25T22:08:37.842Z');
  const t = Date.parse('2026-12-24T04:48:56Z'), type = 'ADVERTISING_CONSTRUCTION';
  const interval = { ProgramType: type, StartEpochMs: start, EndEpochMs: end };
  const row = { PlanetNaturalId: 'AM-783b', HasChamberOfCommerce: true, COGCPrograms: [interval, interval],
    CurrentCOGCProgram: null, CurrentCOGCProgramEndTime: '0001-01-01T00:00:00' };
  for (const time of [start - 1, start, start + 1, t, end - 1, end, end + 1]) {
    const inside = start <= time && time < end;
    assert.equal(resolveCogc(row, time).status, inside ? 'selected' : time < start ? 'scheduled' : 'expired');
    assert.equal(matchesCogc(row, type, time), inside);
    assert.equal(matchesCogc(row, null, time), false);
  }
  assert.equal(resolveCogc({ HasChamberOfCommerce: true, COGCPrograms: [interval] }, t).status, 'selected');
  for (const patch of [{ CurrentCOGCProgram: 'OTHER' },
    { CurrentCOGCProgramEndTime: new Date(end + 1).toISOString() },
    { CurrentCOGCProgramEndTime: 'bad' }, { COGCPrograms: [interval, { ...interval, StartEpochMs: start + 1 }] }]) {
    assert.equal(resolveCogc({ ...row, ...patch }, t).status, 'uncertain');
    assert.equal(matchesCogc({ ...row, ...patch }, type, t), false);
  }
  assert.equal(resolveCogc({ ...row, CurrentCOGCProgramEndTime: new Date(end).toISOString() }, t).status, 'selected');
});

test('manual conversion retains only canonical public upkeep and first receipt', async () => {
  const input = read('sample'), data = read('baseline');
  const row = input.planets.find(p=>p.HasChamberOfCommerce);
  row.COGCUpkeeps = ['RAT','MCG','DW','PE'].map(Ticker=>({
    Ticker,Amount:15,CurrentAmount:0,DueDate:'2026-12-26T10:00:00+02:00',Company:'private'
  }));
  const {state} = await normalize(k=>input[k],baseline(data),now,false);
  const normalized = state.planets.get(row.PlanetId);
  assert.doesNotMatch(JSON.stringify(normalized),/private/);
  const {output} = convert(data,state,now);
  const planet = output.planets.find(p=>p.PlanetId===row.PlanetId);
  assert.equal(planet.UpkeepSeenAt,now);
  assert.deepEqual(planet.COGCUpkeeps.map(m=>m.Ticker),['DW','MCG','PE','RAT']);
  assert.equal(planet.COGCUpkeeps[0].DueDate,'2026-12-26T08:00:00.000Z');
});
