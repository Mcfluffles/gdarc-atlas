import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { baseline, readBaseline } from './baseline.mjs';
import { check, epoch, gateway, index } from './contract.mjs';
import { checkBaseline, reviewPath, verified } from './prepare.mjs';
import { hash, paths } from './source.mjs';
import { diff } from './report.mjs';
import { gatewayNetwork } from '../../src/utils/gateways.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const file = 'gateways.json';
const json = data => JSON.stringify(data, null, 2) + '\n';

export function project(data, rows, retrieved) {
  const cutoff = epoch(retrieved, 'retrieval');
  const prior = index(data.gateways, 'GatewayId', 'previous');
  const incoming = index(rows, 'GatewayId', 'candidate');
  for (const [id, old] of prior) {
    const next = incoming.get(id);
    check(next, 'Missing installation ' + id);
    check(next.NaturalId === old.NaturalId && next.LocationNaturalId === old.LocationNaturalId, 'Identity change ' + id);
    check(epoch(next.Timestamp, id) >= epoch(old.Timestamp, id, true), 'Older observation ' + id);
  }
  const output = [...incoming.keys()].sort().map(id => {
    const row = incoming.get(id);
    const g = gateway(row);
    check(epoch(g.Timestamp, id) <= cutoff, 'Future observation ' + id);
    // Exclude volatile fuel telemetry. Never copy costs, contractors or old defaults.
    delete g.FuelPerJump;
    delete g.AvailableFuelUnits;
    delete g.MaxFuelUnits;
    return { ...g, RetrievedAt: retrieved };
  });
  const network = records => gatewayNetwork(records, data.systems, data.planets);
  network(rows); // Check the inspection's SystemId against the current local parent.
  const { counts, anomalies } = network(output);
  const changes = diff('gateways', new Map([...prior].map(([id, row]) => [id, gateway(row, true)])),
    new Map(output.map(row => [row.GatewayId, gateway(row)])), false);
  return { output, before: network(data.gateways).counts, counts, anomalies, changes };
}

export function applyGateway(path, stage, approved, plan, move = renameSync) {
  const digest = hash(json(plan));
  check(digest === approved, 'Stale approval');
  verified(join(stage, 'plan.json'), digest);
  const bytes = readFileSync(join(stage, file));
  check(hash(bytes) === plan.outputHash, 'Staged digest changed');
  const original = readFileSync(path);
  check(hash(original) === plan.previousHash, 'Baseline changed');
  writeFileSync(join(stage, 'previous.json'), original, { flag: 'wx' });
  const pending = join(stage, 'validated.json');
  writeFileSync(pending, bytes, { flag: 'wx' });
  verified(pending, plan.outputHash);
  move(pending, path);
}

function run() {
  const { values: { from, out, apply } } = parseArgs({ options: {
    from: { type: 'string' }, out: { type: 'string' }, apply: { type: 'string' }
  } });
  const source = reviewPath(root, from), stage = reviewPath(root, out);
  for (const dir of [source, join(root, 'public'), join(root, 'src')]) check(lstatSync(dir).isDirectory(), 'Unsafe path ' + dir);
  const { manifestHash, comparisonHash } = JSON.parse(readFileSync(join(root, 'docs/atlas-08c/provenance.json')));
  const manifest = verified(join(source, 'manifest.json'), manifestHash);
  const report = verified(join(source, 'comparison.json'), comparisonHash).layers.gateways;
  const meta = manifest.sources.gateways, candidate = manifest.candidates[file];
  check(manifest.scope === 'live dry run' && manifest.publicationAuthorized === false &&
    meta.url === 'https://api.fnar.net' + paths.gateways && meta.status === 200, 'Live Gateway evidence required');
  check(candidate.key === 'GatewayId' && candidate.status === report.status &&
    isDeepStrictEqual(candidate.blockers, report.blockers), 'Inconsistent evidence');
  const rows = verified(join(source, file), candidate.sha256);
  check(rows.length === candidate.count && rows.length === meta.count && rows.length === report.count, 'Truncated snapshot');
  const { data, provenance } = readBaseline(root, false);
  checkBaseline(manifest.baseline, provenance);
  const path = join(root, 'public', file);
  check(lstatSync(path).isFile(), 'Unsafe target');
  const { output, ...summary } = project(data, rows, meta.retrieved);
  const plan = { manifestHash, comparisonHash, meta, candidate, ...summary,
    revision: provenance.revision, previousHash: provenance.files['public/' + file], outputHash: hash(json(output)) };
  if (apply === undefined) {
    mkdirSync(stage);
    writeFileSync(join(stage, file), json(output), { flag: 'wx' });
    writeFileSync(join(stage, 'plan.json'), json(plan), { flag: 'wx' });
  }
  check(lstatSync(stage).isDirectory(), 'Unsafe stage');
  baseline({ ...data, gateways: verified(join(stage, file), plan.outputHash) });
  if (apply === undefined) console.log('Review plan.json and staged file before --apply', hash(json(plan)));
  else applyGateway(path, stage, apply, plan);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
