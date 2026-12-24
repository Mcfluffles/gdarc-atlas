/* global globalThis */
import { projectBill, explicit } from './chambers.js';
// The worker and the browser enforce the same publication boundary.
import { gatewayNetwork } from './gateways.js';

export const layers = ['gateways', 'planets', 'population'];
export const hour = 3600000;
export const cadence = { gateways: hour, planets: 24 * hour, population: 24 * hour };
export const flags = ['HasLocalMarket', 'HasWarehouse', 'HasShipyard', 'HasChamberOfCommerce', 'HasAdministrationCenter'];
const tiers = ['Pioneer', 'Settler', 'Technician', 'Engineer', 'Scientist'];
const planetKeys = ['PlanetId', 'COGCObservedAt', 'FacilitiesObservedAt', 'COGCPrograms',
  'CurrentCOGCProgram', 'CurrentCOGCProgramEndTime', ...flags];
const numeric = ['JumpsPerDay','MaxShipVolume','LinkingRadius','CapacityUpgrades','VolumeUpgrades',
  'DistanceUpgrades','UpgradeCurrentCapacity','UpgradeCurrentVolume','UpgradeCurrentDistance',
  'UpgradeTargetCapacity','UpgradeTargetVolume','UpgradeTargetDistance'];
const times = ['Established','LinkEstablished','UpgradeCreated'];
const gatewayKeys = ['GatewayId','NaturalId','Name','LocationNaturalId','OperationalState','Timestamp',
  'LinkStatus','OutgoingLink','IncomingLinks','UpgradeStatus', ...numeric, ...times];

export function requireValid(condition) {
  if (!condition) throw Error('Incompatible snapshot');
}
export const pick = (row, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(row,k)).map(k => [k,row[k]]));
export const programFields = p => pick(p, planetKeys);
export const gatewayFields = g => pick(g, gatewayKeys);
const keysOnly = (value, keys) => requireValid(value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every(k => keys.includes(k)));
const validTime = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(v)
  && Number.isFinite(Date.parse(v)) && new Date(v.slice(0,10)).toISOString().slice(0,10) === v.slice(0,10);
const token = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 512;
const natural = n => Number.isSafeInteger(n) && n >= 0;

export async function digest(bytes) {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,'0')).join('');
}

export function compatibility({systems, planets, gateways, population}) {
  const identities = [1, systems.map(s => [s.SystemId,s.NaturalId]),
    planets.map(p => [p.PlanetId,p.PlanetNaturalId,p.SystemId,p.COGCObservedAt,p.FacilitiesObservedAt]),
    gateways.map(g => [g.GatewayId,g.LocationNaturalId,g.NaturalId,g.Timestamp]),
    Object.entries(population).map(([id,r]) => [id,r.Timestamp])];
  return digest(new TextEncoder().encode(JSON.stringify(identities)));
}

export function validateLayer(key, rows, base, now) {
  let oldest = Infinity, newest = 0, network;
  function observed(time, floor = 0) {
    requireValid(natural(time) && time >= floor && time <= now);
    oldest = Math.min(oldest, time);
    newest = Math.max(newest, time);
  }
  if (key === 'gateways') {
    network = gatewayNetwork(rows, base.systems, base.planets);
    requireValid(!network.anomalies.length);
    for (const g of rows) {
      keysOnly(g, gatewayKeys);
      requireValid(validTime(g.Timestamp) && Array.isArray(g.IncomingLinks) &&
        new Set(g.IncomingLinks).size === g.IncomingLinks.length &&
        (g.LinkStatus === 'UNLINKED' ? g.OutgoingLink === null && !g.IncomingLinks.length :
          g.LinkStatus === 'ESTABLISHED' && token(g.OutgoingLink) && g.IncomingLinks.length === 1 &&
          g.IncomingLinks[0] === g.OutgoingLink));
      requireValid(numeric.every(k => g[k] == null || (Number.isFinite(g[k]) && g[k] >= 0)));
      requireValid(g.UpgradeStatus == null || token(g.UpgradeStatus));
      requireValid(times.every(k => g[k] == null || (validTime(g[k]) && Date.parse(g[k]) <= now)));
      observed(Date.parse(g.Timestamp));
    }
    for (const old of base.gateways) {
      const g = network.byId.get(old.GatewayId);
      requireValid(g && g.LocationNaturalId === old.LocationNaturalId && g.NaturalId === old.NaturalId &&
        Date.parse(g.Timestamp) >= Date.parse(old.Timestamp));
    }
  } else if (key === 'planets') {
    requireValid(Array.isArray(rows) && rows.length === base.planets.length);
    rows.forEach((p,i) => {
      const old = base.planets[i];
      keysOnly(p, [...planetKeys,...extension]);
      validateChamber(p,now);
      requireValid(p.PlanetId === old.PlanetId && flags.every(k => typeof p[k] === 'boolean'));
      for (const field of ['COGCObservedAt','FacilitiesObservedAt']) {
        requireValid(validTime(p[field]));
        observed(Date.parse(p[field]), Date.parse(old[field]));
      }
      requireValid(p.CurrentCOGCProgram == null || token(p.CurrentCOGCProgram));
      const end = p.CurrentCOGCProgramEndTime;
      requireValid(end == null || /^0001-01-01T00:00:00(\.0+)?Z?$/.test(end) || validTime(end));
      requireValid(Array.isArray(p.COGCPrograms));
      for (const r of p.COGCPrograms) {
        keysOnly(r, ['StartEpochMs','EndEpochMs','ProgramType']);
        requireValid(natural(r.StartEpochMs) && natural(r.EndEpochMs) && r.StartEpochMs < r.EndEpochMs &&
          r.EndEpochMs <= 8640000000000000 && (r.ProgramType === null || token(r.ProgramType)));
      }
    });
  } else {
    requireValid(key === 'population' && rows && !Array.isArray(rows));
    const worlds = new Map(base.planets.map(p => [p.PlanetNaturalId,p.PlanetName]));
    requireValid(Object.keys(base.population).every(k => Object.hasOwn(rows,k)));
    for (const [code,r] of Object.entries(rows)) {
      keysOnly(r, ['PlanetNaturalId','PlanetName','Timestamp','ExplorersGrace','Workforce']);
      requireValid(worlds.has(code) && code === r.PlanetNaturalId && worlds.get(code) === r.PlanetName &&
        typeof r.ExplorersGrace === 'boolean');
      observed(r.Timestamp, base.population[code]?.Timestamp);
      keysOnly(r.Workforce, tiers);
      for (const t of tiers) {
        const fields = ['Population','Unemployed','OpenJobs'];
        keysOnly(r.Workforce[t], fields);
        requireValid(fields.every(k => natural(r.Workforce[t][k])));
      }
    }
  }
  requireValid(newest > 0);
  return { oldest, newest, network };
}

// 08E readers validate only data. Keep its exact schema in the same hashed
// file, with an optional versioned extension joined exclusively by PlanetId.
const extension = ['COGCUpkeeps','UpkeepSeenAt','ChamberEvidence'];
export function packLayer(key,layer,data) {
  const body = {schema:1,key,layer,data};
  if (layer === 'planets') {
    body.data = data.map(programFields);
    body.chambers = {version:1,rows:data.filter(p => p.HasChamberOfCommerce)
      .map(p => pick(p,['PlanetId',...extension]))};
  }
  return body;
}

export function unpackLayer(body) {
  if (!Object.hasOwn(body,'chambers')) {
    if (body.layer === 'planets') body.data.forEach(p => keysOnly(p,planetKeys));
    return body.data;
  }
  const { chambers, data } = body;
  keysOnly(chambers,['version','rows']);
  requireValid(body.layer === 'planets' && chambers.version === 1 && Array.isArray(chambers.rows));
  const rows = new Map(chambers.rows.map(r => [r.PlanetId,r]));
  requireValid(rows.size === chambers.rows.length && rows.size === data.filter(p => p.HasChamberOfCommerce).length);
  return data.map(p => {
    keysOnly(p,planetKeys);
    if (!p.HasChamberOfCommerce) return p;
    const row = rows.get(p.PlanetId);
    keysOnly(row,['PlanetId',...extension]);
    requireValid(extension.every(k => Object.hasOwn(row,k)));
    return {...p,...row};
  });
}

function validateChamber(p,now) {
  if (!extension.some(k => Object.hasOwn(p,k))) return;
  const bill = projectBill(p.COGCUpkeeps);
  const receipt = ms => natural(ms) && ms > 0 && ms <= now;
  requireValid(p.HasChamberOfCommerce && bill && JSON.stringify(bill) === JSON.stringify(p.COGCUpkeeps));
  requireValid(bill.length ? receipt(p.UpkeepSeenAt) : p.UpkeepSeenAt === null);
  const e = p.ChamberEvidence;
  if (e === null) return requireValid(!explicit(p.CurrentCOGCProgram));
  keysOnly(e,['type','end','start','until','seen','source']);
  const date = ms => natural(ms) && ms <= 8640000000000000;
  requireValid(token(e.type) && explicit(e.type) && (!explicit(p.CurrentCOGCProgram) || e.type === p.CurrentCOGCProgram) &&
    (e.end === null || date(e.end)) && (e.source === 'Legacy' ? e.seen === null : e.source === 'FNAR' && receipt(e.seen)) &&
    ((e.start === null && e.until === null) || (date(e.start) && date(e.until) && e.start < e.until &&
      (e.seen === null || (e.start <= e.seen && e.seen < e.until)))));
}
