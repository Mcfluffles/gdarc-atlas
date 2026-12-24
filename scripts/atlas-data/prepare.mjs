import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual as equal } from 'node:util';
import { readBaseline, baseline } from './baseline.mjs';
import { check, epoch, index } from './contract.mjs';
import { hash, parse, paths } from './source.mjs';
import { keys } from './report.mjs';
import { convert, targets } from './convert.mjs';

// This review covers only this complete inspection. A different run needs new review.
const manifestHash = '2d7f2729082a4458b5c1327f5c8d3654f31c078880de668059d2ead1b7487e5d';
const comparisonHash = '24ed2b1555f22f34d87aa7f8696f7605f82f73dded45338b7a50f4331878abd9';
const svgHash = 'b93cb22b6ede632240ff594a553fddc4aee45f8eb455644164b3beafc75f1481';
const root = fileURLToPath(new URL('../../', import.meta.url));
const regular = path => check(lstatSync(path).isFile(), 'unsafe file ' + path);
const directory = path => check(lstatSync(path).isDirectory(), 'unsafe directory ' + path);
const json = value => JSON.stringify(value, null, 2) + '\n';

export function verified(path, digest) {
  regular(path);
  const bytes = readFileSync(path);
  check(hash(bytes) === digest, 'digest mismatch ' + path);
  return parse(bytes, path);
}

export function reviewPath(parent, value) {
  check(/^\.atlas-review\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value), 'unsafe review path');
  directory(join(parent, '.atlas-review'));
  return join(parent, value);
}

export function checkBaseline(expected, actual) {
  check(expected.synthetic === false && equal(actual, expected), 'stale or synthetic baseline');
}

export function evidence(dir) {
  directory(dir);
  const manifest = verified(join(dir, 'manifest.json'), manifestHash);
  check(manifest.scope === 'live dry run' && manifest.publicationAuthorized === false, 'live inspection required');
  for (const [key, path] of Object.entries(paths)) {
    const s = manifest.sources[key];
    check(s.status === 200 && s.url === 'https://api.fnar.net' + path && s.count > 0, 'missing source ' + key);
  }
  const comparison = verified(join(dir, 'comparison.json'), comparisonHash);
  const state = {};
  for (const [layer, key] of Object.entries(keys)) {
    const file = layer + '.json';
    const meta = manifest.candidates[file];
    const rows = verified(join(dir, file), meta.sha256);
    const report = comparison.layers[layer];
    check(meta.key === key && meta.count === rows.length && meta.count === report.count
      && meta.status === report.status && equal(meta.blockers, report.blockers), 'invalid candidate ' + layer);
    state[layer] = index(rows, key, layer);
  }
  return { state, manifest };
}

// Backups and staged files survive even a process interruption.
export function replace(publicDir, stage, digests, rename = renameSync) {
  const backup = join(stage, 'originals');
  mkdirSync(backup);
  const files = Object.values(targets);
  for (const file of files) {
    const path = join(publicDir, file);
    regular(path);
    const bytes = readFileSync(path);
    check(hash(bytes) === digests['public/' + file], 'changed before write ' + file);
    writeFileSync(join(backup, file), bytes, { flag: 'wx' });
    writeFileSync(join(stage, file + '.new'), readFileSync(join(stage, file)), { flag: 'wx' });
  }
  const written = [];
  try {
    for (const file of files) {
      rename(join(stage, file + '.new'), join(publicDir, file));
      written.push(file);
    }
  } catch (error) {
    for (const file of written) renameSync(join(backup, file), join(publicDir, file));
    throw error;
  }
}

function prepare() {
  const { values: { from, out, apply } } = parseArgs({ options: {
    from: { type: 'string' }, out: { type: 'string' }, apply: { type: 'string' }
  } });
  const stage = reviewPath(root, out);
  const { state, manifest } = evidence(reviewPath(root, from));
  for (const dir of ['public', 'src']) directory(join(root, dir));
  for (const file of Object.keys(manifest.baseline.files)) regular(join(root, file));
  const svg = join(root, 'public/PrUn_universe_map_normalized.svg');
  regular(svg);
  check(hash(readFileSync(svg)) === svgHash, 'geometry changed');
  const { data, provenance } = readBaseline(root, false);
  checkBaseline(manifest.baseline, provenance);
  const { output, summary } = convert(data, state, epoch(manifest.asOf, 'asOf'));
  const plan = {
    manifestHash, comparisonHash, svgHash, ...manifest,
    decisions: {
      systems: 'Names and aliases only. Mirror names in stars. Keep connections, measurements and geometry.',
      planets: 'Main feed names, environment at legacy precision, facilities and COGC. Keep resources and verified requirements.',
      population: 'Latest verified observations only, including dated stale reports.',
      sites: 'Inclusive counts cannot establish vacancy. Keep plots and cache.',
      gateways: 'Unlinked installations and link semantics pending 08C. Keep legacy file.',
      materials: 'No substantive change. Keep bytes.'
    },
    summary, outputs: {}
  };
  if (apply === undefined) mkdirSync(stage);
  else directory(stage);
  const reread = {};
  for (const [layer, file] of Object.entries(targets)) {
    const bytes = JSON.stringify(output[layer], null, { stars: 2, population: 4 }[layer]);
    const path = join(stage, file);
    plan.outputs[file] = hash(bytes);
    if (apply === undefined) writeFileSync(path, bytes, { flag: 'wx' });
    reread[layer] = verified(path, plan.outputs[file]);
    check(equal(reread[layer], output[layer]), 'lossy serialization ' + file);
  }
  baseline({ ...data, ...reread });
  const path = join(stage, 'plan.json');
  const digest = hash(json(plan));
  if (apply === undefined) {
    writeFileSync(path, json(plan), { flag: 'wx' });
    console.log('Review', path, 'then repeat with --apply', digest);
  } else {
    check(apply === digest, 'stale plan');
    verified(path, digest);
    replace(join(root, 'public'), stage, provenance.files);
    console.log('Applied reviewed 08B files. Originals retained under', stage);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) prepare();
