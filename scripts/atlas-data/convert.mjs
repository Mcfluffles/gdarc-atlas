import { chamberFields, projectBill } from '../../src/utils/chambers.js';
import { isDeepStrictEqual as equal } from 'node:util';
import { determinePlanetTier } from '../../src/utils/planetTier.js';
import { formerNames, freshness, resolveCogc } from '../../src/utils/snapshot.js';
import { baseline } from './baseline.mjs';
import { check, environment, epoch, fields, programs, select, string, tiers } from './contract.mjs';
import { diff, keys } from './report.mjs';

export const targets = {
  systems: 'prun_universe_data.json', stars: 'systemstars.json',
  planets: 'planet_data.json', population: 'population_data.json'
};

function renamed(row, code, field, incoming, aliases) {
  const name = string(incoming[field], code);
  const previous = formerNames(row, code, name, row[field]);
  const result = { ...row, [field]: name };
  if (row[field] !== name) {
    aliases.push({ code, from: row[field], to: name });
    result.NameObservedAt = incoming.Timestamp;
  }
  if (previous.length) result.Aliases = previous;
  else delete result.Aliases;
  return result;
}

export function workforce(prior, observations, worlds, now, holds) {
  const output = { ...prior };
  for (const [code, row] of observations) {
    const old = prior[code];
    check(worlds.has(code) && row.PlanetNaturalId === code && row.Timestamp <= now, code + ': invalid report');
    if (row.Source === 'FNAR') {
      check(epoch(row.ReportTimestamp, code) === row.Timestamp, code + ': report timestamp');
    } else {
      check(row.Source === 'newer baseline' && old && old.Timestamp === row.Timestamp, code + ': source');
      holds.push([code, 'older report']);
      continue;
    }
    const next = {
      PlanetNaturalId: code, PlanetName: worlds.get(code).PlanetName, Timestamp: row.Timestamp,
      ExplorersGrace: row.ExplorersGrace, Workforce: Object.fromEntries(tiers.map(t =>
        [t, select(row.Workforce[t], ['Population', 'Unemployed', 'OpenJobs'])]))
    };
    if (!old || next.Timestamp > old.Timestamp) output[code] = next;
    else if (next.Timestamp < old.Timestamp || !equal(old, next)) {
      holds.push([code, next.Timestamp < old.Timestamp ? 'older report' : 'same-time conflict']);
    }
  }
  for (const code of Object.keys(prior)) if (!observations.has(code)) holds.push([code, 'missing report']);
  return output;
}

function classify(rows, now) {
  const counts = {};
  for (const row of rows) {
    const { status, reason } = resolveCogc(row, now);
    const key = status + ': ' + reason;
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

export function convert(data, state, now) {
  const before = baseline(data);
  const summary = { layers: {}, aliases: [], holds: [], tiersVerified: 0 };
  const allowed = {
    systems: ['Name'], stars: [], categories: [], materials: [],
    planets: ['PlanetName', 'COGCPrograms', 'COGCUpkeeps', ...Object.keys(environment)]
  };
  for (const layer of Object.keys(keys)) {
    const d = diff(layer, before[layer], state[layer], false);
    summary.layers[layer] = { prior: d.baseline, candidate: d.count, fields: d.fields };
    if (allowed[layer]) {
      check(!d.added.length && !d.removed.length, layer + ': identity set changed');
      for (const key of Object.keys(d.fields)) check(allowed[layer].includes(key), layer + ': review ' + key);
    }
  }
  // Connections, parent IDs, resources, material joins and verified requirements
  // have all been compared above, with rounding only for legacy measurements.
  const systems = data.systems.map(row => {
    const src = state.systems.get(row.SystemId);
    const time = epoch(src.Timestamp, row.NaturalId);
    check(time <= now && time >= epoch(row.NameObservedAt || row.Timestamp, row.NaturalId, true), 'system timestamp');
    const out = renamed(row, row.NaturalId, 'Name', src, summary.aliases);
    delete out.UserNameSubmitted;
    return out;
  });
  const byId = new Map(systems.map(row => [row.SystemId, row]));
  const stars = data.stars.map(row => {
    const system = byId.get(row.SystemId);
    const out = { ...row, Name: system.Name };
    delete out.UserNameSubmitted;
    return out;
  });
  const planets = data.planets.map(row => {
    const src = state.planets.get(row.PlanetId);
    const code = row.PlanetNaturalId;
    const time = epoch(src.Timestamp, code);
    check(time <= now, code + ': future observation');
    const out = { ...row };
    for (const field of ['COGCVotes', 'Namer', 'NamingDataEpochMs', 'UserNameSubmitted']) delete out[field];
    if (time < epoch(row.COGCObservedAt || row.Timestamp, code, true)) {
      summary.holds.push([code, 'older planet observation']);
      return out;
    }
    Object.assign(out, fields(src, code, environment));
    // Preserve the original binary32 values where the measurement was equivalent.
    for (const key of Object.keys(environment)) {
      if (typeof out[key] === 'number' && Math.fround(out[key]) === Math.fround(row[key])) out[key] = row[key];
    }
    out.FacilitiesObservedAt = src.Timestamp;
    out.COGCObservedAt = src.Timestamp;
    out.COGCPrograms = programs(src.COGCPrograms, code, true);
    delete out.CurrentCOGCProgram;
    delete out.CurrentCOGCProgramEndTime;
    Object.assign(out, fields(src, code, { CurrentCOGCProgram: string, CurrentCOGCProgramEndTime: string }, true));
    if ('COGCUpkeeps' in src || 'COGCUpkeeps' in row) {
      delete out.COGCUpkeeps;
      delete out.ChamberEvidence;
      delete out.UpkeepSeenAt;
      Object.assign(out,chamberFields(row,out,projectBill(src.COGCUpkeeps) || [],now));
    }
    return renamed(out, code, 'PlanetName', src, summary.aliases);
  });
  const worlds = new Map(planets.map(p => [p.PlanetNaturalId, p]));
  const population = workforce(data.population, state.population, worlds, now, summary.holds);
  const output = { systems, stars, planets, population };
  const after = baseline({ ...data, ...output });
  for (const p of planets) {
    const old = before.planets.get(p.PlanetId);
    check(equal(after.planets.get(p.PlanetId).BuildRequirements, old.BuildRequirements)
      && determinePlanetTier(old.BuildRequirements) === determinePlanetTier(p.BuildRequirements), p.PlanetNaturalId + ': tier');
    summary.tiersVerified++;
  }
  for (const layer of Object.keys(keys)) {
    const d = diff(layer, after[layer], state[layer], false);
    Object.assign(summary.layers[layer], { final: after[layer].size, remaining: d.changed.length,
      additionsHeld: d.added.length, removalsHeld: d.removed.length });
    if (layer !== 'sites' && layer !== 'gateways') {
      const held = new Set(summary.holds.map(([code]) => code));
      for (const { id } of d.changed) check(held.has(after.planets.get(id)?.PlanetNaturalId || id), 'unexpected drift ' + id);
    }
  }
  summary.cogc = { before: classify(data.planets, now), after: classify(planets, now) };
  summary.workforce = Object.fromEntries(Object.entries(
    Object.groupBy(planets, p => freshness(population[p.PlanetNaturalId], now))
  ).map(([key, rows]) => [key, rows.length]));
  return { output, summary };
}
