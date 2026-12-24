import { isDeepStrictEqual } from 'node:util';
import { by, check, compare, epoch, select, tiers } from './contract.mjs';

export const keys = {
  systems: 'SystemId', stars: 'SystemId', categories: 'MaterialCategoryId', materials: 'MaterialId',
  planets: 'PlanetId', sites: 'PlanetId', gateways: 'GatewayId', population: 'PlanetNaturalId'
};

function coverage(rows) {
  const counts = {};
  for (const row of rows) {
    for (const [k, v] of Object.entries(row)) {
      const c = counts[k] ??= { present: 0, null: 0, missing: rows.length };
      c.present++;
      c.missing--;
      if (v === null) c.null++;
    }
  }
  return Object.fromEntries(Object.entries(counts).sort(by(0)));
}

function ages(rows, now) {
  const buckets = { future: 0, through7days: 0, through30days: 0, older: 0, unknown: 0 };
  const dates = [];
  for (const { Timestamp } of rows) {
    if (Timestamp == null) { buckets.unknown++; continue; }
    const time = typeof Timestamp === 'number' ? Timestamp : epoch(Timestamp, 'observation');
    dates.push(time);
    const days = (now - time) / 86400000;
    buckets[days < 0 ? 'future' : days <= 7 ? 'through7days' : days <= 30 ? 'through30days' : 'older']++;
  }
  dates.sort(compare);
  const iso = v => v === undefined ? null : new Date(v).toISOString();
  return { min: iso(dates[0]), max: iso(dates.at(-1)), buckets };
}

// Compare only fields with a legacy counterpart. Avoid counting new provenance as a content change.
function comparable(layer, row) {
  if (layer === 'population') return {
    PlanetName: row.PlanetName, ExplorersGrace: row.ExplorersGrace,
    Workforce: Object.fromEntries(tiers.map(t => [t, select(row.Workforce[t], ['Population', 'Unemployed', 'OpenJobs'])]))
  };
  const omit = {
    systems: ['MeteoroidDensity'], planets: ['Plots', 'RequirementsSource', 'ActiveIntervals',
      'CurrentCOGCProgram', 'CurrentCOGCProgramEndTime'], gateways: ['SystemId'], sites: ['Count', 'LegacyAvailable']
  };
  return select(row, Object.keys(row).filter(k => k !== 'Timestamp' && !omit[layer]?.includes(k)));
}

// Atlas stores many measurements as binary32. Compare at that precision only for
// measurements, never for identifiers, epochs, workforce arithmetic or facility state.
const measurements = new Set(['PositionX', 'PositionY', 'PositionZ', 'Mass', 'MassSol',
  'Luminosity', 'MeteoroidDensity', 'Gravity', 'Pressure', 'Temperature', 'Fertility']);

function precisionOnly(key, a, b) {
  if (key === 'Resources') {
    const rounded = rows => rows.map(r => ({ ...r, Factor: Math.fround(r.Factor) }));
    return isDeepStrictEqual(rounded(a), rounded(b));
  }
  return measurements.has(key) && Number.isFinite(Math.fround(a)) && Math.fround(a) === Math.fround(b);
}

export function diff(layer, before, after, slice) {
  const rounding = {}, precisionOnlyIds = [], newlyObservedCapacity = [];
  const added = [], removed = [], changed = [], timestampOnly = [], fields = {};
  for (const [id, row] of after) {
    const prior = before.get(id);
    if (!prior) { added.push(id); continue; }
    const old = comparable(layer, prior), next = comparable(layer, row);
    if (slice && layer === 'systems') {
      old.Connections = old.Connections.filter(c => after.has(c.ConnectingId));
    }
    const changes = {};
    let rounded = false;
    for (const key of [...new Set([...Object.keys(old), ...Object.keys(next)])].sort()) {
      if (isDeepStrictEqual(old[key], next[key])) continue;
      if (layer === 'sites' && key === 'Plots' && !(key in old)) {
        newlyObservedCapacity.push(id);
        continue;
      }
      if (precisionOnly(key, old[key], next[key])) {
        (rounding[key] ??= []).push(id);
        rounded = true;
        continue;
      }
      fields[key] = (fields[key] || 0) + 1;
      changes[key] = { old: old[key], new: next[key] };
    }
    if (Object.keys(changes).length) changed.push({ id, changes });
    else if (rounded) precisionOnlyIds.push(id);
    else if (prior.Timestamp !== undefined && prior.Timestamp !== row.Timestamp) timestampOnly.push(id);
  }
  if (!slice) for (const id of before.keys()) if (!after.has(id)) removed.push(id);
  for (const ids of Object.values(rounding)) ids.sort();
  return { precisionOnlyIds: precisionOnlyIds.sort(), rounding: Object.fromEntries(Object.entries(rounding).sort(by(0))),
    ...(layer === 'sites' ? { newlyObservedCapacity: newlyObservedCapacity.sort() } : {}),
    baseline: slice ? after.size - added.length : before.size, count: after.size,
    added: added.sort(), removed: removed.sort(), changed: changed.sort(by('id')),
    timestampOnly: timestampOnly.sort(), fields: Object.fromEntries(Object.entries(fields).sort(by(0))) };
}

function ordered(obj) {
  // Arrays here are exception lists, never the components of directed pairs.
  for (const v of Object.values(obj)) {
    if (Array.isArray(v)) v.sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
    else if (v && typeof v === 'object') ordered(v);
  }
}

export function compareLayers({ state, review }, base, now, slice) {
  ordered(review);
  const layers = {};
  for (const [name, key] of Object.entries(keys)) {
    const rows = [...state[name].values()].sort(by(key));
    const changes = diff(name, base[name], state[name], slice);
    const observations = ages(rows, now);
    const blockers = [];
    check(!changes.baseline || changes.removed.length / changes.baseline <= 0.1,
      name + ': more than 10% of baseline IDs disappeared: ' + changes.removed.join(', '));
    if (changes.removed.length) blockers.push('Disappearing IDs require review');
    if (observations.buckets.future) blockers.push('Observations after as-of time');
    layers[name] = { key, observations, coverage: coverage(rows), ...changes, blockers };
  }
  const t = review.topology;
  if (t.added.length || t.removed.length || t.asymmetric.length) {
    layers.systems.blockers.push('Ordinary topology differs or is asymmetric. Keep the routing graph unchanged.');
    layers.stars.blockers.push('Resolve system topology before combining stellar data.');
  }
  if (layers.systems.added.length || layers.systems.removed.length) layers.systems.blockers.push('Check SVG coverage for system identity changes');
  if (Object.keys(layers.systems.fields).some(k => k.startsWith('Position'))) layers.systems.blockers.push('Coordinate differences require review. Never recompute distances.');
  if (Object.values(review.searchCategories).some(c => c.baseline > 0 && !c.candidate)) {
    layers.materials.blockers.push('A search category lost all materials');
    layers.categories.blockers.push('Verify search category mapping');
  }
  if (review.starNames.length) layers.stars.blockers.push('System and star names disagree');
  if (review.missingRequirements.length) layers.planets.blockers.push('Missing FNAR BuildRequirements. Verify tier carry-forward.');
  if (review.cogc.length) layers.planets.blockers.push('Resolve reported COGC, interval and second-newest consumer discrepancies.');
  if (review.bulkNameDifferences.length) layers.planets.blockers.push('Planet names disagree between feeds');
  if (review.regressions.length) layers.population.blockers.push('Newer baseline reports retained');
  if (review.staleReports.length) layers.population.blockers.push('Some latest reports are over 30 days old');
  layers.sites.blockers.push('Inclusive sites are not available plots. Pending game validation.');
  layers.gateways.blockers.push('Review installation evidence separately with atlas:gateways. Links do not establish operational availability.');
  if (review.links.oneWay.length || review.links.contradictions.length || review.links.unknown.length) {
    layers.gateways.blockers.push('Review one-way or inconsistent link evidence.');
  }
  for (const layer of Object.values(layers)) {
    layer.status = layer.blockers.length ? 'needs-investigation' : 'ready-for-review';
  }
  review.unsupported = [
    'No vacancy estimate or automatic assignment of tiers',
    'No generated geometry, route weights or system connection IDs',
    'No COGC votes, workforce fees, personnel or naming identities',
    'Only the documented environment and facility fields are mapped'
  ];
  review.legacyAvailability = [...state.sites.values()].sort(by('PlanetId')).map(site => ({
    ...site, cachedPlots: base.sites.get(site.PlanetId)?.Plots,
    legacyAvailable: base.sites.get(site.PlanetId)?.LegacyAvailable
  }));
  return { layers, ...review };
}

export function markdown(manifest, comparison) {
  const { layers, topology: t, links, names, cogc, overCapacity, regressions } = comparison;
  const lines = [
    '# Atlas inspection — ' + manifest.scope, '', '**Review only. Publication is never authorized.**',
    '', 'Baseline ' + manifest.baseline.revision + ' · As of ' + manifest.asOf,
    '', '| Layer | Baseline | Rows | Added | Removed | Changed | Precision only | Timestamp only | Status |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---|'
  ];
  for (const [name, d] of Object.entries(layers)) {
    lines.push('| ' + [name, d.baseline, d.count, d.added.length, d.removed.length, d.changed.length,
      d.precisionOnlyIds.length, d.timestampOnly.length, d.status].join(' | ') + ' |');
  }
  lines.push('', '## Compatibility', '',
    '- Systems — ' + names.length + ' renamed. Keep previous aliases and natural codes.',
    '- Search categories — ' + Object.entries(comparison.searchCategories)
      .map(([name, counts]) => name + ' ' + counts.baseline + ' → ' + counts.candidate).join(', ') + '.',
    '- Ordinary lanes — ' + t.directed + ' directions, ' + t.pairs + ' pairs, ' + t.added.length +
      ' added, ' + t.removed.length + ' removed, ' + t.asymmetric.length + ' asymmetric.',
    '- Requirements — ' + comparison.missingRequirements.length + ' missing, ' + comparison.carriedRequirements.length +
      ' carried, ' + comparison.noTier.length + ' without a verified tier. COGC flags on ' + cogc.length + ' planets.',
    '- COGC — ' + comparison.currentCount + ' reported current, ' + comparison.consumerDifferences.length +
      ' differences from the bundled consumer and ' + cogc.filter(c => c.issues.includes('second-newest consumer disagrees')).length +
      ' disagreements if the second-newest heuristic is applied to FNAR history.',
    '- Workforce — ' + comparison.reportCount + ' reports, ' + comparison.newReports.length + ' new planets, ' +
      comparison.missingReports.length + ' planets without reports, ' + comparison.staleReports.length +
      ' stale, ' + regressions.length + ' older than baseline.',
    '- Sites — ' + overCapacity.length + ' above capacity, ' + comparison.missingCounts.length +
      ' missing counts, ' + comparison.capacityMismatch.length + ' capacity mismatches.',
    '- Gateways — ' + links.established.length + ' established directions, ' + links.pairs.length +
      ' installation pairs, ' + links.reciprocal.length + ' reciprocal, ' + links.oneWay.length + ' one-way, ' +
      links.contradictions.length + ' contradictions, ' + links.impaired.length + ' impaired established origins.');
  for (const [name, d] of Object.entries(layers)) {
    const { min, max, buckets } = d.observations;
    lines.push('', '### ' + name + ' · ' + d.key, '', ...d.blockers.map(b => '- ' + b),
      '- Observations ' + (min ? min + ' to ' + max : 'undated') + ' · ' + JSON.stringify(buckets),
      '- Changed fields ' + JSON.stringify(d.fields));
  }
  for (const [title, rows] of Object.entries({ names, cogc, overCapacity, regressions,
    impaired: links.impaired, unlinked: links.unlinked, contradictions: links.contradictions, oneWay: links.oneWay })) {
    if (!rows.length) continue;
    lines.push('', '### ' + title, '', ...rows.slice(0, 10).map(v => '- ' + JSON.stringify(v)
      .replaceAll('<', '&lt;').replaceAll('>', '&gt;').slice(0, 400)));
  }
  lines.push('', 'Lists show at most 10 examples. See comparison.json for all IDs, field coverage and differences,',
    'and manifest.json for provenance, SHA-256 and retrieval times.', '');
  return lines.join('\n');
}
