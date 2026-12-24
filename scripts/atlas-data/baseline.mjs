import { projectBill } from '../../src/utils/chambers.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { hash, parse } from './source.mjs';
import {
  bool, check, environment, fields, gateway, index, integer, list, positive, programs,
  record, requirements, resources, stamp, starFields, string, systemFields, tiers, unique
} from './contract.mjs';

export function readBaseline(root, synthetic) {
  const files = {};
  function read(file) {
    const bytes = readFileSync(join(root, file));
    files[file] = hash(bytes);
    return parse(bytes, file);
  }
  const data = synthetic ? read('tests/atlas-data/baseline.json') : {
    systems: read('public/prun_universe_data.json'), stars: read('public/systemstars.json'),
    planets: read('public/planet_data.json'), materials: read('public/material_data.json'),
    graph: read('public/graph_data.json'), population: read('public/population_data.json'),
    cache: read('public/total_plots_cache.json'), available: read('public/plots_data.json'),
    gateways: read('public/gateways.json'), duchies: read('src/territories.json'),
    special: read('src/specialTerritories.json')
  };
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  return { data, provenance: { revision, files, synthetic } };
}

export function baseline(data) {
  const systems = index(data.systems, 'SystemId', 'systems');
  const codes = index(data.systems, 'NaturalId', 'systems');
  const stars = index(data.stars, 'SystemId', 'stars');
  check(stars.size === systems.size, 'star count');
  const directed = new Set();
  for (const [id, s] of systems) {
    const star = stars.get(id);
    check(star?.NaturalId === s.NaturalId && star.SectorId === s.SectorId, id + ': star mismatch');
    check(/^[A-Z]{2}-\d{3}$/.test(s.NaturalId), id + ': natural code');
    const Connections = [...index(s.Connections, 'ConnectingId', id, true).keys()].sort().map(ConnectingId => {
      check(systems.has(ConnectingId) && id !== ConnectingId, id + ': invalid baseline connection ' + ConnectingId);
      directed.add(JSON.stringify([id, ConnectingId]));
      return { ConnectingId };
    });
    systems.set(id, { ...fields(s, id, { ...systemFields, Timestamp: stamp }), Connections });
    stars.set(id, fields(star, id, { SystemId: string, ...starFields, Timestamp: stamp }));
  }
  const edges = new Map();
  for (const { start, end, distance } of list(data.graph.edges, 'graph.edges', true)) {
    positive(distance, 'distance');
    for (const key of [[start, end], [end, start]]) {
      check(directed.delete(JSON.stringify(key)), 'graph mismatch ' + key.join('/'));
    }
    const pair = [start, end].sort();
    unique(edges, JSON.stringify(pair), pair, 'graph');
  }
  check(!directed.size, 'graph missing connections');
  const assigned = new Map();
  function assign(code, sector, name, sectorId) {
    const s = codes.get(code);
    check(s && code.startsWith(sector + '-') && (!sectorId || s.SectorId === sectorId), 'territory mismatch ' + code);
    unique(assigned, s.SystemId, name, 'territory');
  }
  for (const { name, sectors } of Object.values(record(data.duchies, 'duchies'))) {
    for (const [sector, ids] of Object.entries(sectors)) {
      for (const code of list(ids, sector, true)) assign(code, sector, name);
    }
  }
  check(assigned.size, 'missing duchy assignments');
  for (const entry of list(data.special, 'special')) {
    for (const code of entry.codes) assign(code, entry.sector, entry.name, entry.sectorId);
  }
  const materials = index(data.materials, 'MaterialId', 'materials');
  index(data.materials, 'Ticker', 'materials');
  const categories = new Map();
  for (const [id, m] of materials) {
    materials.set(id, fields(m, id, {
      MaterialId: string, Ticker: string, CategoryName: string, CategoryId: string, Name: string, Timestamp: stamp
    }));
    const known = categories.get(m.CategoryId);
    check(!known || known.CategoryName === m.CategoryName, 'ambiguous category ' + m.CategoryId);
    categories.set(m.CategoryId, { MaterialCategoryId: m.CategoryId, CategoryName: m.CategoryName });
  }
  index([...categories.values()], 'CategoryName', 'categories');
  const planets = index(data.planets, 'PlanetId', 'planets');
  const planetCodes = index(data.planets, 'PlanetNaturalId', 'planets');
  for (const [id, p] of planets) {
    const parent = systems.get(p.SystemId);
    check(parent && p.PlanetNaturalId.slice(0, -1) === parent.NaturalId, id + ': wrong system');
    planets.set(id, {
      ...fields(p, id, { PlanetId: string, PlanetNaturalId: string, PlanetName: string, SystemId: string, ...environment, Timestamp: stamp }),
      Resources: resources(p.Resources, id, materials, true),
      BuildRequirements: requirements(p.BuildRequirements, id, materials),
      ...(p.HasChamberOfCommerce && 'COGCUpkeeps' in p ? {COGCUpkeeps:projectBill(p.COGCUpkeeps) || []} : {}),
      COGCPrograms: programs(p.COGCPrograms, id, true)
    });
  }
  // Keep only projected records in lookup tables too.
  for (const p of planets.values()) planetCodes.set(p.PlanetNaturalId, p);
  for (const s of systems.values()) codes.set(s.NaturalId, s);
  const population = new Map();
  for (const [code, value] of Object.entries(record(data.population, 'population'))) {
    check(planetCodes.has(code) && value.PlanetNaturalId === code, 'population mismatch ' + code);
    const Workforce = Object.fromEntries(tiers.map(t => [t, fields(value.Workforce[t], code + '.' + t, {
      Population: integer, Unemployed: integer, OpenJobs: integer
    })]));
    const Timestamp = integer(value.Timestamp, code);
    check(Number.isFinite(new Date(Timestamp).getTime()), code + ': invalid population timestamp');
    population.set(code, { PlanetNaturalId: code, PlanetName: string(value.PlanetName, code),
      Timestamp, ExplorersGrace: bool(value.ExplorersGrace, code), Workforce });
  }
  const sites = new Map();
  for (const key of ['cache', 'available']) {
    const rows = Object.entries(record(data[key], key));
    check(rows.length, 'empty ' + key);
    for (const [code, count] of rows) {
      const p = planetCodes.get(code);
      check(p, 'unknown ' + key + ' planet ' + code);
      const site = sites.get(p.PlanetId) ?? { PlanetId: p.PlanetId, PlanetNaturalId: code };
      site[key === 'cache' ? 'Plots' : 'LegacyAvailable'] = integer(count, code);
      sites.set(p.PlanetId, site);
    }
  }
  check(population.size, 'empty population baseline');
  const gateways = index(data.gateways, 'GatewayId', 'gateways');
  index(data.gateways, 'NaturalId', 'gateways');
  for (const [id, g] of gateways) {
    if (g.OutgoingLink != null) check(g.OutgoingLink !== id && gateways.has(g.OutgoingLink), 'bad baseline target ' + id);
    check(planetCodes.has(g.LocationNaturalId) || codes.has(g.LocationNaturalId), id + ': bad Gateway location');
    const install = gateway(g, true);
    for (const from of install.IncomingLinks ?? []) {
      check(from !== id && gateways.has(from), 'bad baseline incoming ' + id);
    }
    gateways.set(id, install);
  }
  return { systems, codes, assigned, stars, edges, planets, planetCodes, materials, categories, population, sites, gateways };
}
