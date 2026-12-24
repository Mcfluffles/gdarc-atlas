import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { hash, parse, paths, retrieve } from './source.mjs';
import { by, check, epoch, list, record } from './contract.mjs';
import { readBaseline, baseline } from './baseline.mjs';
import { normalize } from './normalize.mjs';
import { compareLayers, keys, markdown } from './report.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const json = value => JSON.stringify(value, null, 2) + '\n';

function destination(root, out) {
  check(typeof out === 'string' && /^\.atlas-review\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(out),
    'Use --out .atlas-review/NEW-RUN');
  const folder = join(root, '.atlas-review');
  const entry = path => lstatSync(path, { throwIfNoEntry: false });
  if (!entry(folder)) mkdirSync(folder, { mode: 0o700 });
  check(entry(folder).isDirectory(), 'Output root must be a real directory');
  const final = join(root, out);
  check(!entry(final), 'Existing run or symlink: ' + out);
  return { folder, final };
}

export async function inspect(args, { root = project, get = retrieve, write = writeFileSync } = {}) {
  const { values: options } = parseArgs({ args, options: {
    live: { type: 'boolean' }, fixture: { type: 'string' }, out: { type: 'string' },
    'as-of': { type: 'string' }, 'repository-slice': { type: 'boolean' }
  } });
  const { live, fixture, out } = options;
  const slice = !!options['repository-slice'];
  check((live ? fixture === undefined && !slice : !!fixture), 'Choose --fixture FILE or --live');
  const now = epoch(options['as-of'] ?? new Date().toISOString(), 'as-of');
  destination(root, out);
  const sources = {};
  const manifest = {
    scope: live ? 'live dry run' : slice ? 'sample only (matching repository IDs)' : 'sample only (synthetic baseline)',
    publicationAuthorized: false, asOf: new Date(now).toISOString(), sources, candidates: {}
  };
  let sample;
  if (fixture) {
    const bytes = readFileSync(fixture);
    sample = record(parse(bytes, 'fixture'), 'fixture');
    manifest.fixture = { sha256: hash(bytes), path: fixture };
  }
  let stage = 'baseline';
  async function load(key) {
    stage = key;
    if (sample) {
      const rows = list(sample[key], key, true);
      sources[key] = { path: paths[key], count: rows.length };
      return rows;
    }
    const { rows, metadata } = await get(key);
    sources[key] = metadata;
    return rows;
  }
  let result, comparison;
  try {
    const input = readBaseline(project, !live && !slice);
    manifest.baseline = input.provenance;
    const base = baseline(input.data);
    result = await normalize(load, base, now, slice);
    stage = 'sitecounts';
    if (live) check(result.review.missingCounts.length <= result.state.planets.size * 0.1,
      'more than 10% of planets have unknown inclusive counts');
    stage = 'comparison';
    comparison = compareLayers(result, base, now, slice);
  } catch (error) {
    throw Error(stage + ' invalid: ' + error.message, { cause: error });
  }
  const { folder, final } = destination(root, out);
  const temp = mkdtempSync(join(folder, '.pending-'));
  try {
    for (const [layer, key] of Object.entries(keys)) {
      const payload = json([...result.state[layer].values()].sort(by(key)));
      const file = layer + '.json';
      write(join(temp, file), payload, { flag: 'wx' });
      const { count, status, observations, blockers } = comparison.layers[layer];
      manifest.candidates[file] = { key, count, status, observations, blockers, sha256: hash(payload) };
    }
    write(join(temp, 'comparison.json'), json(comparison), { flag: 'wx' });
    write(join(temp, 'report.md'), markdown(manifest, comparison), { flag: 'wx' });
    write(join(temp, 'manifest.json'), json(manifest), { flag: 'wx' });
    destination(root, out);
    renameSync(temp, final);
  } catch (err) {
    rmSync(temp, { recursive: true, force: true });
    throw err;
  }
  return final;
}

if (import.meta.main) {
  try {
    const path = await inspect(process.argv.slice(2));
    console.log('Review only. No publication authorized. See ' + join(path, 'report.md'));
  } catch (err) {
    console.error('INVALID — inspection failed. No candidate published. ' + err.message.slice(0, 1200));
    process.exitCode = 1;
  }
}
