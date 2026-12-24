import { projectBill } from '../../src/utils/chambers.js';
import { resolveCogc } from '../../src/utils/snapshot.js';
import {
  bool, by, check, date, environment, epoch, fields, fraction, gateway, index, integer, list, number,
  positive, programs, record, requirements, resources, string, systemFields, tiers, unique
} from './contract.mjs';

function sameIdentity(base, key, value, where) {
  if (base) check(base[key] === value, where + ': changed ' + key + ' from ' + base[key] + ' to ' + value);
}

function child(row, planets, codeKey) {
  const planet = planets.get(row.PlanetId);
  check(planet && planet.PlanetNaturalId === row[codeKey], row.PlanetId + ': planet identity mismatch ' + row[codeKey]);
  if ('SystemId' in row) sameIdentity(planet, 'SystemId', row.SystemId, row.PlanetId);
  return planet;
}

// Input order has no significance, including the two ends of an ordinary lane.
function geography(rows, base, review, partial) {
  const systems = index(rows, 'SystemId', 'systems');
  index(rows, 'NaturalId', 'systems');
  const parents = new Map(), directed = new Map(), pairs = new Map();
  for (const [id, s] of systems) {
    const old = base.systems.get(id);
    const code = string(s.NaturalId, id);
    check(/^[A-Z]{2}-\d{3}$/.test(code), id + ': invalid natural code');
    sameIdentity(old, 'NaturalId', code, id);
    sameIdentity(old, 'SectorId', s.SectorId, id);
    sameIdentity(old, 'SubSectorId', s.SubSectorId, id);
    sameIdentity(base.codes.get(code), 'SystemId', id, code);
    if (old && old.Name !== s.Name) review.names.push({ id, code, old: old.Name, new: string(s.Name, code) });
    for (const planet of list(s.PlanetIds, code + '.PlanetIds')) unique(parents, planet, id, code + '.PlanetIds');
    const Connections = list(s.Connections, code + '.Connections').map(target => {
      check(systems.has(target) && target !== id, code + ': unknown or self connection ' + target);
      const pair = [id, target].sort();
      unique(directed, JSON.stringify([id, target]), [id, target], code + '.Connections');
      pairs.set(JSON.stringify(pair), pair);
      return { ConnectingId: target };
    }).sort(by('ConnectingId'));
    systems.set(id, {
      ...fields(s, code, { ...systemFields, Timestamp: date }), Connections,
      MeteoroidDensity: positive(s.MeteroidDensity, code + '.MeteroidDensity')
    });
  }
  for (const [id, name] of base.assigned) {
    if (!partial) check(systems.has(id), name + ': assigned system missing ' + id);
  }
  const prior = new Map([...base.edges].filter(([, pair]) => !partial || pair.every(id => systems.has(id))));
  const difference = (a, b) => [...a].filter(([k]) => !b.has(k)).map(([, pair]) => pair);
  review.topology = {
    directed: directed.size, pairs: pairs.size, baselinePairs: prior.size,
    asymmetric: [...directed.values()].filter(([a, b]) => !directed.has(JSON.stringify([b, a]))),
    added: difference(pairs, prior), removed: difference(prior, pairs)
  };
  return { systems, parents };
}

function stellar(rows, systems, review) {
  const stars = index(rows, 'SystemId', 'stars');
  index(rows, 'StarId', 'stars');
  for (const [id, star] of stars) {
    const s = systems.get(id);
    check(s && s.NaturalId === star.SystemNaturalId && s.SectorId === star.SectorId, id + ': star identity mismatch');
    if ('SubSectorId' in star) sameIdentity(s, 'SubSectorId', star.SubSectorId, id);
    if (star.SystemName !== s.Name) review.starNames.push({ id, name: s.Name, stellar: string(star.SystemName, id) });
    stars.set(id, {
      ...fields(star, id, { SystemId: string, Luminosity: positive, Mass: positive, MassSol: positive, Timestamp: date }),
      MeteoroidDensity: s.MeteoroidDensity
    });
  }
  for (const id of systems.keys()) check(stars.has(id), 'missing star ' + id);
  return stars;
}

function dictionary(rows, categories, base, review, partial) {
  const materials = index(rows, 'MaterialId', 'materials');
  const tickers = index(rows, 'Ticker', 'materials');
  for (const [id, m] of materials) {
    const category = categories.get(m.MaterialCategoryId);
    check(category, id + ': missing category ' + m.MaterialCategoryId);
    materials.set(id, {
      ...fields(m, id, { MaterialId: string, Name: string, Ticker: string, Timestamp: date }),
      CategoryId: category.MaterialCategoryId, CategoryName: category.CategoryName
    });
  }
  for (const m of base.materials.values()) sameIdentity(tickers.get(m.Ticker), 'MaterialId', m.MaterialId, m.Ticker);
  const prior = partial ? new Map([...base.materials].filter(([id]) => materials.has(id))) : base.materials;
  for (const name of ['ores', 'gases', 'liquids', 'minerals']) {
    const count = map => [...map.values()].filter(m => m.CategoryName === name).length;
    review.searchCategories[name] = { baseline: count(prior), candidate: count(materials) };
  }
  return materials;
}

function cogc(row, id, now, review, old) {
  const history = programs(row.COGCPrograms, id);
  const current = fields(row, id, { CurrentCOGCProgram: string, CurrentCOGCProgramEndTime: string }, true);
  const reported = current.CurrentCOGCProgram;
  const end = current.CurrentCOGCProgramEndTime;
  // FNAR uses the .NET minimum date when it has no stated end.
  if (end != null && !/^0001-01-01T00:00:00(?:\.0+)?Z?$/.test(end)) epoch(end, id);
  const active = history.filter(p => p.StartEpochMs <= now && now < p.EndEpochMs);
  const legacy = (history.at(-2) ?? history.at(-1))?.ProgramType ?? null;
  if (reported != null) review.currentCount++;
  if (old) {
    const before = (old.COGCPrograms.at(-2) ?? old.COGCPrograms.at(-1))?.ProgramType ?? null;
    if (before !== reported) review.consumerDifferences.push({ id, before, reported });
  }
  const issues = [];
  const { status, reason } = resolveCogc({ ...current, COGCPrograms: history, HasChamberOfCommerce: row.HasChamberOfCommerce }, now);
  if (status === 'uncertain' || status === 'unverified' || status === 'schedule') issues.push(reason);
  if (history.some((p, i) => i && p.StartEpochMs < history[i - 1].EndEpochMs &&
    JSON.stringify(p) !== JSON.stringify(history[i - 1]))) issues.push('overlap');
  if (legacy !== reported) issues.push('second-newest consumer disagrees');
  if (issues.length) review.cogc.push({ id, issues, reported, legacy, active });
  const bill = projectBill(row.COGCUpkeeps);
  if (!bill) review.cogc.push({ id, issues:['Invalid upkeep'] });
  return { ...current, COGCPrograms: history, ActiveIntervals: active,
    ...(row.HasChamberOfCommerce && ('COGCUpkeeps' in row || old?.COGCUpkeeps) ? {COGCUpkeeps:bill || []} : {}) };
}

function worlds(rows, base, state, review, now) {
  const { systems, parents, materials } = state;
  const planets = index(rows, 'PlanetId', 'planets');
  index(rows, 'NaturalId', 'planets');
  for (const [id, p] of planets) {
    const SystemId = parents.get(id);
    const code = p.NaturalId;
    check(SystemId && code.slice(0, -1) === systems.get(SystemId).NaturalId && /[a-z]$/.test(code),
      id + ': missing or inconsistent parent for ' + code);
    if ('SystemId' in p) check(p.SystemId === SystemId, id + ': wrong system');
    const old = base.planets.get(id);
    sameIdentity(old, 'PlanetNaturalId', code, id);
    sameIdentity(old, 'SystemId', SystemId, id);
    sameIdentity(base.planetCodes.get(code), 'PlanetId', id, code);
    const planet = {
      PlanetId: id, SystemId, PlanetNaturalId: code, PlanetName: string(p.Name, id),
      ...fields(p, code, { ...environment, Timestamp: date }),
      ...fields(p, code, { Plots: integer }, true),
      Resources: resources(p.Resources, code, materials), ...cogc(p, code, now, review, old)
    };
    if (p.BuildRequirements == null) {
      review.missingRequirements.push(code);
      const source = Object.hasOwn(p, 'BuildRequirements') ? 'null' : 'missing';
      if (old && old.BuildRequirements.every(m => materials.get(m.MaterialId)?.Ticker === m.MaterialTicker)) {
        planet.BuildRequirements = old.BuildRequirements;
        planet.RequirementsSource = 'verified baseline (' + source + ' at FNAR)';
        review.carriedRequirements.push(code);
      } else {
        planet.RequirementsSource = 'unavailable (' + source + ' at FNAR)';
        review.noTier.push(code);
      }
    } else {
      planet.BuildRequirements = requirements(p.BuildRequirements, code, materials);
      planet.RequirementsSource = 'FNAR';
    }
    planets.set(id, planet);
  }
  for (const id of parents.keys()) check(planets.has(id), 'missing planet ' + id);
  return planets;
}

function sites(rows, planets, base, review) {
  const counts = index(rows, 'PlanetId', 'sitecounts');
  for (const row of counts.values()) child(row, planets, 'PlanetNaturalId');
  const sites = new Map();
  for (const [id, p] of planets) {
    const row = counts.get(id);
    const code = p.PlanetNaturalId;
    const value = { PlanetId: id, PlanetNaturalId: code, ...fields(p, code, { Plots: integer }, true) };
    if (row && 'PlanetName' in row && row.PlanetName !== p.PlanetName) {
      review.bulkNameDifferences.push({ code, source: 'sitecounts', name: string(row.PlanetName, code) });
    }
    if (row) Object.assign(value, fields(row, code, { Count: integer, Timestamp: date }, true));
    const old = base.sites.get(id);
    if (value.Count == null) review.missingCounts.push(code);
    if (value.Plots == null) review.missingCapacity.push(code);
    if (value.Plots != null && value.Count != null && value.Count > value.Plots) review.overCapacity.push(value);
    if (old?.Plots != null && old.Plots !== p.Plots) review.capacityMismatch.push(code);
    sites.set(id, value);
  }
  return sites;
}

// public/update_population.py matches available workers to jobs after flooring the previous unemployment.
export function summarize(row, code) {
  const Workforce = {};
  for (const tier of tiers) {
    const label = code + '.' + tier;
    const Population = integer(row['NextPopulation' + tier], label + '.NextPopulation');
    const delta = integer(row['PopulationDifference' + tier], label + '.PopulationDifference', -Number.MAX_SAFE_INTEGER);
    const rate = fraction(row['UnemploymentRate' + tier], label + '.UnemploymentRate');
    const jobs = integer(row['OpenJobs' + tier], label + '.OpenJobs');
    const previous = integer(Math.max(0, Population - delta), label + '.previous');
    const net = integer(Math.floor(previous * rate) + delta - jobs, label + '.net', -Number.MAX_SAFE_INTEGER);
    Workforce[tier] = { Population, Unemployed: Math.max(0, net), OpenJobs: Math.max(0, -net) };
    const happiness = 'AverageHappiness' + tier;
    if (happiness in row) Workforce[tier].AverageHappiness = row[happiness] === null ? null : number(row[happiness], label);
  }
  return {
    Timestamp: epoch(row.ReportTimestamp, code), ReportTimestamp: row.ReportTimestamp,
    SimulationPeriod: integer(row.SimulationPeriod, code), ExplorersGrace: bool(row.ExplorersGraceEnabled, code), Workforce
  };
}

export function workforce(rows, planets, base, review, now) {
  const bulk = index(rows, 'PlanetId', 'population');
  const result = new Map(), ids = new Set();
  for (const row of bulk.values()) {
    const p = child(row, planets, 'NaturalId');
    const code = p.PlanetNaturalId;
    const old = base.population.get(code);
    if (row.Name !== p.PlanetName) review.bulkNameDifferences.push({ code, source: 'population', name: string(row.Name, code) });
    let latest;
    const seen = new Map();
    for (const report of list(row.PopulationReports, code + '.PopulationReports')) {
      record(report, code);
      const id = string(report.PlanetPopulationReportId, code);
      if ('PlanetId' in report) check(report.PlanetId === p.PlanetId, code + ': wrong report planet');
      check(!ids.has(id), code + ': duplicate report ' + id);
      ids.add(id);
      const summary = summarize(report, code);
      const time = summary.Timestamp;
      check(time <= now, code + ': future report ' + report.ReportTimestamp);
      const prior = seen.get(time);
      check(!prior || JSON.stringify(prior) === JSON.stringify(summary), code + ': contradictory report tie at ' + time);
      seen.set(time, summary);
      if (!latest || time > latest.Timestamp) latest = summary;
    }
    if (!latest) {
      review.missingReports.push(code);
      continue;
    }
    if (!old) review.newReports.push(code);
    if (now - latest.Timestamp > 30 * 86400000) review.staleReports.push(code);
    if (old && latest.Timestamp < old.Timestamp) {
      review.regressions.push({ code, observed: latest.Timestamp, retained: old.Timestamp });
      result.set(code, { ...old, Source: 'newer baseline', RejectedReportTimestamp: latest.ReportTimestamp });
    } else {
      result.set(code, { PlanetNaturalId: code, PlanetName: p.PlanetName, ...latest, Source: 'FNAR' });
    }
  }
  for (const id of planets.keys()) check(bulk.has(id), 'missing population planet ' + id);
  review.reportCount = ids.size;
  check(result.size, 'no workforce observations');
  return result;
}

function installations(rows, state, base, review) {
  const locations = new Map();
  for (const [id, s] of state.systems) unique(locations, s.NaturalId, id, 'system location');
  for (const p of state.planets.values()) unique(locations, p.PlanetNaturalId, p.SystemId, 'planet location');
  const gateways = index(rows, 'GatewayId', 'gateways');
  const codes = index(rows, 'NaturalId', 'gateways');
  for (const g of base.gateways.values()) sameIdentity(codes.get(g.NaturalId), 'GatewayId', g.GatewayId, g.NaturalId);
  for (const [id, row] of gateways) {
    const g = gateway(row);
    sameIdentity(base.gateways.get(id), 'NaturalId', g.NaturalId, id);
    const SystemId = locations.get(g.LocationNaturalId);
    check(SystemId, id + ': unknown location ' + g.LocationNaturalId);
    gateways.set(id, { ...g, SystemId });
  }
  const links = review.links;
  const pairs = new Map();
  for (const [id, g] of gateways) {
    const target = g.OutgoingLink;
    if (g.LinkStatus && (g.LinkStatus === 'ESTABLISHED' && !target || g.LinkStatus === 'UNLINKED' && target)) {
      links.contradictions.push([id, 'LinkStatus', g.LinkStatus]);
    }
    for (const source of g.IncomingLinks ?? []) {
      if (source === id) links.self.push(id);
      else if (!gateways.has(source)) links.dangling.push([source, id]);
      else if (gateways.get(source).OutgoingLink !== id) links.contradictions.push([source, id, 'incoming only']);
    }
    if (!target) {
      if (g.LinkStatus === 'UNLINKED') links.unlinked.push(g.NaturalId);
      else links.unknown.push(g.NaturalId);
      continue;
    }
    if (target === id) { links.self.push(id); continue; }
    const other = gateways.get(target);
    if (!other) { links.dangling.push([id, target]); continue; }
    links.directed.push([id, target]);
    if (g.LinkStatus === 'ESTABLISHED') {
      links.established.push([id, target]);
      if (g.OperationalState !== 'OPERATIONAL') links.impaired.push(g.NaturalId);
    }
    if (other.IncomingLinks && !other.IncomingLinks.includes(id)) links.contradictions.push([id, target, 'missing incoming']);
    const pair = [id, target].sort();
    pairs.set(JSON.stringify(pair), pair);
    if (other.OutgoingLink !== id) links.oneWay.push([id, target]);
    else if (id < target) links.reciprocal.push(pair);
  }
  links.pairs = [...pairs.values()];
  check(!links.self.length && !links.dangling.length, 'invalid Gateway joins ' + JSON.stringify({ self: links.self, dangling: links.dangling }));
  return gateways;
}

export async function normalize(load, base, now, partial) {
  const review = {
    bulkNameDifferences: [], currentCount: 0, consumerDifferences: [], names: [], starNames: [],
    searchCategories: {}, cogc: [], missingRequirements: [], carriedRequirements: [], noTier: [],
    missingCounts: [], missingCapacity: [], capacityMismatch: [], overCapacity: [],
    newReports: [], missingReports: [], staleReports: [], regressions: [],
    links: { directed: [], established: [], impaired: [], unlinked: [], unknown: [], oneWay: [], reciprocal: [],
      contradictions: [], self: [], dangling: [] }
  };
  // Await one feed at a time. Retain only projected fields across the two bulk requests.
  const state = geography(await load('systems'), base, review, partial);
  state.stars = stellar(await load('stars'), state.systems, review);
  const categories = index(await load('categories'), 'MaterialCategoryId', 'categories');
  index([...categories.values()], 'CategoryName', 'categories');
  for (const [id, c] of categories) categories.set(id, fields(c, id, {
    MaterialCategoryId: string, CategoryName: string, Timestamp: date
  }));
  state.categories = categories;
  state.materials = dictionary(await load('materials'), categories, base, review, partial);
  state.planets = worlds(await load('planets'), base, state, review, now);
  state.sites = sites(await load('sitecounts'), state.planets, base, review);
  state.gateways = installations(await load('gateways'), state, base, review);
  state.population = workforce(await load('population'), state.planets, base, review, now);
  delete state.parents;
  return { state, review };
}
