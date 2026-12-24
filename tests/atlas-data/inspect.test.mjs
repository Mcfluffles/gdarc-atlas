import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { inspect } from '../../scripts/atlas-data/inspect.mjs';
import { baseline } from '../../scripts/atlas-data/baseline.mjs';
import { normalize } from '../../scripts/atlas-data/normalize.mjs';
import { compareLayers } from '../../scripts/atlas-data/report.mjs';
import { hash, retrieve } from '../../scripts/atlas-data/source.mjs';

const source = 'tests/atlas-data/sample.json';
const read = path => JSON.parse(readFileSync(path));
const sample = () => read(source);
const old = () => read('tests/atlas-data/baseline.json');
const asOf = '2026-12-24T04:25:00Z';
const now = Date.parse(asOf);
async function run(input = sample(), prior = old()) {
  const base = baseline(prior);
  const result = await normalize(k => input[k], base, now, false);
  return { ...result.state, summary: compareLayers(result, base, now, false) };
}

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'atlas-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const args = (name, file = source) => ['--fixture', file, '--as-of', asOf, '--out', '.atlas-review/' + name];

test('offline bundle hashes and comparison are invariant under reordered feeds and nested arrays', async t => {
  const root = sandbox(t);
  const options = { root, get: () => assert.fail('network request during fixture inspection') };
  const a = await inspect(args('first'), options);
  const fixture = sample();
  for (const rows of Object.values(fixture)) {
    rows.reverse();
    for (const row of rows) {
      for (const value of Object.values(row)) if (Array.isArray(value)) value.reverse();
    }
  }
  const file = join(root, 'shuffled.json');
  writeFileSync(file, JSON.stringify(fixture));
  const b = await inspect(args('second', file), options);
  const manifest = read(join(a, 'manifest.json'));
  assert.match(manifest.scope, /sample only/);
  assert.equal(manifest.publicationAuthorized, false);
  assert.equal(Object.keys(manifest.candidates).length, 8);
  for (const [file, meta] of Object.entries(manifest.candidates)) {
    assert.equal(hash(readFileSync(join(a, file))), meta.sha256);
    assert.equal(hash(readFileSync(join(b, file))), meta.sha256);
  }
  for (const name of ['report.md', 'comparison.json']) {
    assert.deepEqual(readFileSync(join(a, name)), readFileSync(join(b, name)));
  }
  assert.deepEqual(read(join(b, 'manifest.json')).candidates, manifest.candidates);
  await assert.rejects(inspect(args('first'), options), /Existing run/);
});

test('reject unsafe paths and symlinks, remove pending data on late failure', async t => {
  const root = sandbox(t);
  const folder = join(root, '.atlas-review');
  const outside = join(root, 'public');
  mkdirSync(outside);
  for (const out of ['public/foo', 'src/foo', '.atlas-review/../public', '.atlas-review/a/b', '/absolute', '.atlas-review/..']) {
    await assert.rejects(inspect(['--live', '--out', out], { root }), /Use --out/);
  }
  symlinkSync(outside, folder);
  await assert.rejects(inspect(args('escape'), { root }), /real directory/);
  rmSync(folder);
  mkdirSync(folder);
  symlinkSync(outside, join(folder, 'escape'));
  await assert.rejects(inspect(args('escape'), { root }), /symlink/);
  let writes = 0;
  await assert.rejects(inspect(args('late'), { root, write(...values) {
    if (++writes === 5) throw Error('disk full');
    writeFileSync(...values);
  } }), /disk full/);
  assert.deepEqual(readdirSync(folder), ['escape']);
  assert.deepEqual(readdirSync(outside), []);
});

test('CLI fails closed on absent or conflicting modes and malformed input', async t => {
  const root = sandbox(t);
  for (const values of [[], ['--live', ...args('bad')], ['--live', '--repository-slice']]) {
    await assert.rejects(inspect(values, { root }), /Choose/);
  }
  const bad = join(root, 'bad.json');
  writeFileSync(bad, '{"secret":"do-not-print",');
  await assert.rejects(inspect(args('bad', bad), { root }), /malformed/);
  const result = spawnSync(process.execPath, ['scripts/atlas-data/inspect.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /INVALID/);
  assert.deepEqual(readdirSync(join(root, '.atlas-review')), []);
});

test('fixed anonymous retrieval, Retry-After and bounded attempts', async () => {
  let calls = 0;
  const waits = [];
  const { metadata } = await retrieve('systems', {
    request(url, options) {
      assert.equal(url, 'https://api.fnar.net/map/systems');
      assert.equal(options.redirect, 'manual');
      assert.equal(options.method, 'GET');
      assert.equal(options.credentials, 'omit');
      assert.deepEqual(options.headers, { Accept: 'application/json' });
      if (++calls === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '2' } });
      return Response.json(sample().systems);
    },
    wait: ms => waits.push(ms)
  });
  assert.equal(metadata.attempts, 2);
  assert.deepEqual(waits, [2000]);
  for (const [status, expected] of [[503, 3], [401, 1], [301, 1]]) {
    calls = 0;
    await assert.rejects(retrieve('stars', { wait() {}, request() {
      calls++;
      return new Response(null, { status });
    } }), /HTTP/);
    assert.equal(calls, expected);
  }
  await assert.rejects(retrieve('company'), /Unknown/);
});

test('request errors, unexpected bodies, invalid numbers and response limits', async () => {
  for (const body of ['<html>down</html>', '[1e999]', '[]', '{"error":"bad"}']) {
    await assert.rejects(retrieve('planets', { request: () => new Response(body, {
      headers: { 'Content-Type': 'application/json' }
    }) }), /malformed|nonempty/);
  }
  await assert.rejects(retrieve('systems', { request: () => new Response('[]') }), /expected JSON/);
  await assert.rejects(retrieve('stars', { request: () => Response.json([{}]), limit: 2 }), /limit/);
  await assert.rejects(retrieve('gateways', { request() { throw new TypeError('offline'); }, wait() {} }), /offline/);
});

test('cross-layer identity, topology and measurement validation', async () => {
  const { systems, stars, materials, planets, summary } = await run();
  assert.deepEqual(summary.names, [{ id: 's0', code: 'SL-132', old: 'SL-132', new: 'Luminary' }]);
  assert.equal(summary.topology.pairs, 2);
  assert.equal(summary.topology.directed, 4);
  assert.equal(stars.get('s0').MeteoroidDensity, 1.5);
  assert.equal(systems.get('s0').Connections[0].ConnectingId, 's1');
  assert.equal(materials.get('m1').CategoryName, 'gases');
  assert.deepEqual(planets.get('p0').Resources[1], { MaterialId: 'm1', ResourceType: 'GASEOUS', Factor: .125 });
  assert.equal(summary.layers.materials.timestampOnly.length, 4);
  const input = sample();
  input.systems[0].PositionX = 0.5;
  input.systems[0].Connections = [];
  input.systems[1].Connections = ['s2'];
  input.systems[2].Connections = [];
  const { summary: drift } = await run(input);
  assert.deepEqual(drift.topology.removed, [['s0', 's1']]);
  assert.deepEqual(drift.topology.asymmetric, [['s1', 's2']]);
  assert.equal(drift.layers.systems.status, 'needs-investigation');
  assert.equal(drift.layers.stars.status, 'needs-investigation');
});

test('invalid input and partial joins are rejected with context', async () => {
  for (const [change, reason] of [
    [x => x.systems.push(x.systems[0]), /duplicate/],
    [x => x.systems[0].PlanetIds.push('p1'), /duplicate/],
    [x => x.systems[0].SectorId = 'other', /SectorId/],
    [x => x.systems[0].Connections.push('s1'), /duplicate/],
    [x => x.systems[0].Connections.push('s0'), /self/],
    [x => x.systems[0].Connections.push('bad'), /unknown/],
    [x => x.systems[0].MeteroidDensity = -1, /number/],
    [x => x.stars.pop(), /missing star/],
    [x => x.stars[0].Luminosity = Infinity, /number/],
    [x => x.population.pop(), /missing population planet/],
    [x => x.population[1].NaturalId = 'XX-123a', /identity/],
    [x => x.sitecounts[0].PlanetNaturalId = 'XX-123a', /identity/],
    [x => x.planets[0].Resources[0].MaterialId = 'bad', /unknown resource/],
    [x => x.categories.pop(), /missing category/],
    [x => x.planets[0].Timestamp = '2026-02-30T00:00:00Z', /timestamp/],
    [x => x.planets[0].HasWarehouse = 'false', /boolean/],
    [x => x.planets.pop(), /missing planet/],
    [x => x.gateways[0].OutgoingLink = 'g0', /self/],
    [x => x.gateways[0].OutgoingLink = 'unknown', /dangling/],
    [x => x.gateways[1].LocationNaturalId = 'Katoa', /location/],
    [x => x.gateways = [x.gateways[0]], /10%/],
    [x => x.gateways = [], /nonempty/]
  ]) {
    const input = sample();
    change(input);
    await assert.rejects(run(input), reason);
  }
  const bad = old();
  bad.graph.edges[0].end = 's2';
  await assert.rejects(run(sample(), bad), /graph/);
});

test('latest report parity with inherited floor and net jobs across five tiers', async () => {
  const { population, summary } = await run();
  const cadia = population.get('HM-301b');
  assert.equal(cadia.SimulationPeriod, 3);
  assert.equal(cadia.ExplorersGrace, false);
  assert.equal(cadia.Timestamp, Date.parse('2026-12-18T01:00:00Z'));
  assert.equal(Object.values(cadia.Workforce).reduce((sum, tier) => sum + tier.Population, 0), 11442);
  assert.deepEqual(cadia.Workforce, {
    Pioneer: { Population: 3497, Unemployed: 424, OpenJobs: 0 },
    Settler: { Population: 6479, Unemployed: 0, OpenJobs: 11 },
    Technician: { Population: 1095, Unemployed: 0, OpenJobs: 27 },
    Engineer: { Population: 370, Unemployed: 31, OpenJobs: 0 },
    Scientist: { Population: 1, Unemployed: 0, OpenJobs: 0 }
  });
  assert.deepEqual(summary.staleReports, ['UV-351a']);
  assert.deepEqual(summary.newReports, ['UV-351a']);
  assert.deepEqual(summary.missingReports, ['SL-132a']);
  assert.equal(population.has('SL-132a'), false);
});

test('keep newer baseline and refuse invalid, contradictory or future reports', async () => {
  const prior = old();
  prior.population['HM-301b'].Timestamp = now;
  const { population, summary } = await run(sample(), prior);
  assert.equal(population.get('HM-301b').Source, 'newer baseline');
  assert.equal(population.get('HM-301b').Workforce.Pioneer.Population, 5);
  assert.equal(summary.regressions.length, 1);
  const input = sample();
  const reports = input.population[1].PopulationReports;
  reports[1].ReportTimestamp = reports[0].ReportTimestamp;
  await assert.rejects(run(input), /contradictory/);
  reports[1].ReportTimestamp = '2027-01-01T00:00:00Z';
  await assert.rejects(run(input), /future/);
  reports[1].ReportTimestamp = 'yesterday';
  await assert.rejects(run(input), /timestamp/);
});

test('COGC is interval-based, tier provenance explicit and private fields excluded', async () => {
  const input = sample();
  const row = input.planets[1];
  row.COGCPrograms[2].Votes = ['never export'];
  row.COGCPrograms[2].StartTime = '2026-12-23T00:00:00Z';
  row.CurrentCOGCProgram = 'REPORTED';
  input.gateways[1].Upkeeper = 'never export';
  input.planets[0].BuildRequirements = null;
  const { planets, gateways, summary } = await run(input);
  assert.match(planets.get('p0').RequirementsSource, /baseline.*null/);
  assert.equal(planets.get('p1').ActiveIntervals.length, 2);
  assert.equal(planets.get('p1').CurrentCOGCProgram, 'REPORTED');
  assert.ok(summary.cogc[0].issues.includes('overlap'));
  assert.doesNotMatch(JSON.stringify([[...planets], [...gateways], summary]), /never export/);
  assert.deepEqual(summary.carriedRequirements, ['HM-301b', 'SL-132a', 'UV-351a']);
});

test('unknown sites, zero sites and over-capacity counts are distinct', async () => {
  const { sites, summary } = await run();
  assert.equal('Count' in sites.get('p0'), false);
  assert.equal(sites.get('p1').Count, 0);
  assert.equal(sites.get('p2').Count, 753);
  assert.equal(summary.overCapacity[0].Plots, 387);
  assert.equal('Available' in sites.get('p2'), false);
  const input = sample();
  input.sitecounts[0].Count = null;
  assert.equal((await run(input)).sites.get('p1').Count, null);
});

test('installation identity survives co-location, impairment and one-way inconsistencies', async () => {
  const { gateways, summary: { links } } = await run();
  assert.equal(gateways.size, 5);
  assert.equal(gateways.get('g0').OutgoingLink, null);
  assert.equal(gateways.get('g2').OperationalState, 'UNDER_CONSTRUCTION');
  assert.equal(gateways.get('g0').SystemId, gateways.get('g2').SystemId);
  assert.equal(gateways.get('g4').SystemId, 's0');
  assert.deepEqual(links.reciprocal, [['g3', 'g4']]);
  assert.deepEqual(links.impaired, ['GTW-TEST-B']);
  const input = sample();
  input.gateways[4].OutgoingLink = null;
  const { summary } = await run(input);
  assert.deepEqual(summary.links.oneWay, [['g3', 'g4']]);
  assert.equal(summary.links.contradictions.length, 2);
});

test('repository slices restrict comparable endpoints and never infer a tier from absent build materials', async () => {
  const input = sample();
  input.systems.pop();
  input.stars.pop();
  input.systems[1].Connections.pop();
  input.planets.pop();
  input.sitecounts.pop();
  input.population.pop();
  input.gateways = input.gateways.slice(0, 1);
  input.materials.shift();
  input.planets[0].Resources.shift();
  const base = baseline(old());
  const data = await normalize(k => input[k], base, now, true);
  const result = compareLayers(data, base, now, true);
  assert.deepEqual(result.topology.removed, []);
  assert.equal(result.layers.systems.fields.Connections, undefined);
  assert.deepEqual(result.noTier, ['HM-301b', 'SL-132a']);
  assert.equal('BuildRequirements' in data.state.planets.get('p0'), false);
});

test('measurement comparison preserves source units and distinguishes precision from real change', async () => {
  const input = sample();
  input.planets[0].Gravity = 1.00000001;
  input.planets[1].Gravity = 1.1;
  const result = await run(input);
  assert.deepEqual(result.summary.layers.planets.rounding.Gravity, ['p0']);
  assert.equal(result.summary.layers.planets.fields.Gravity, 1);
  assert.equal(result.planets.get('p0').Gravity, 1.00000001);
});

test('a failed live transport never finalizes even the first layer', async t => {
  const root = sandbox(t);
  await assert.rejects(inspect(['--live', '--out', '.atlas-review/unreachable'], {
    root, get: async () => { throw Error('unreachable'); }
  }), /systems invalid: unreachable/);
  assert.deepEqual(readdirSync(join(root, '.atlas-review')), []);
});
