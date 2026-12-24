import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { check, epoch, fields, bool, string, index, programs } from '../scripts/atlas-data/contract.mjs';
import { workforce as summarize } from '../scripts/atlas-data/normalize.mjs';
import { workforce } from '../scripts/atlas-data/convert.mjs';
import { project } from '../scripts/atlas-data/gateways.mjs';
import { retrieve } from '../scripts/atlas-data/source.mjs';
import { flags, programFields, gatewayFields, hour, validateLayer } from '../src/utils/releases.js';

export function baseline() {
  const read = name => JSON.parse(readFileSync(new URL('../public/' + name + '.json', import.meta.url)));
  return { systems: read('prun_universe_data'), planets: read('planet_data'),
    population: read('population_data'), gateways: read('gateways') };
}

function complete(actual, expected) {
  check(actual >= expected * 0.95, 'Coverage drop');
}

function daily(key, rows, base, previous, now, review) {
  const bulk = index(rows, 'PlanetId', key);
  check(bulk.size === base.planets.length, 'Planet count');
  for (const p of base.planets) {
    const r = bulk.get(p.PlanetId);
    check(r?.NaturalId === p.PlanetNaturalId && (!('SystemId' in r) || r.SystemId === p.SystemId), 'Planet join');
    if (string(r.Name, 'planet') !== p.PlanetName) review.renames++;
  }
  if (key === 'population') {
    const report = { bulkNameDifferences: [], missingReports: [], newReports: [], staleReports: [], regressions: [] };
    const obs = summarize(rows, index(base.planets,'PlanetId','worlds'),
      { population: new Map(Object.entries(previous)) }, report, now);
    complete(obs.size, Object.keys(previous).length);
    const holds = [];
    const output = workforce(previous, obs, index(base.planets,'PlanetNaturalId','worlds'), now, holds);
    review.held = holds.length;
    check(!holds.some(([,reason]) => reason === 'same-time conflict'), 'Report conflict');
    return output;
  }
  const schema = Object.fromEntries(flags.map(k => [k,bool]));
  const result = base.planets.map((p,i) => {
    const old = previous[i], src = bulk.get(p.PlanetId);
    const time = epoch(src.Timestamp, 'planet');
    check(time <= now && Array.isArray(src.Resources), 'Invalid planet');
    if (src.Resources.length !== p.Resources.length ||
        ['Gravity','Temperature','Pressure','Fertility','Surface'].some(k => k in src && Math.fround(src[k]) !== Math.fround(p[k]))) {
      review.outOfScope++;
    }
    const next = { PlanetId:p.PlanetId, COGCObservedAt:src.Timestamp, FacilitiesObservedAt:src.Timestamp,
      COGCPrograms:programs(src.COGCPrograms,'planet'), ...fields(src,'planet',schema),
      ...fields(src,'planet',{CurrentCOGCProgram:string,CurrentCOGCProgramEndTime:string},true) };
    if (time < Math.max(Date.parse(old.COGCObservedAt), Date.parse(old.FacilitiesObservedAt))) {
      review.held++;
      return old;
    }
    if (time === Date.parse(old.COGCObservedAt)) check(equal(next,old), 'Planet tie');
    return next;
  });
  for (const flag of [...flags, 'COGCPrograms']) {
    const count = list => list.filter(p => flag === 'COGCPrograms' ? p[flag].length : p[flag]).length;
    complete(count(result), Math.max(count(previous), count(base.planets)));
  }
  return result;
}

export function candidate(key, rows, base, prior, now) {
  const review = { held:0, renames:0, outOfScope:0 };
  let data;
  if (key === 'gateways') {
    const gateways = prior || base.gateways;
    const projected = project({ ...base, gateways }, rows, new Date(now).toISOString());
    check(!projected.anomalies.length, 'Gateway conflict');
    data = projected.output.map(gatewayFields);
    const byId = index(data,'GatewayId','gateways');
    for (const old of gateways) {
      const g = byId.get(old.GatewayId);
      if (Date.parse(g.Timestamp) === Date.parse(old.Timestamp)) check(equal(g, gatewayFields(old)), 'Gateway tie');
    }
  } else {
    const previous = prior || (key === 'population' ? base.population : base.planets.map(programFields));
    data = daily(key, rows, base, previous, now, review);
    complete(base.planets.length - review.held, base.planets.length);
  }
  const { oldest, newest } = validateLayer(key, data, base, now);
  check(now - newest <= (key === 'gateways' ? 6 : 72) * hour, 'Old source');
  return { data, oldest, newest, review };
}

// Use the importer transport unchanged. Persist long cache and retry holds
// even when the response itself cannot be published.
export async function download(key, state, clock, request = fetch, sleep = ms => new Promise(r => setTimeout(r,ms))) {
  const { rows } = await retrieve(key, {
    wait: ms => sleep(ms + Math.floor(Math.random()*501)),
    request: async (url, init) => {
      const response = await request(url, init);
      const headers = response.headers;
      const retry = headers.get('retry-after');
      const maxAge = headers.get('cache-control')?.match(/\bmax-age=(\d+)/i);
      const expires = Date.parse(headers.get('expires'));
      const now = clock();
      const until = retry && /^\d+$/.test(retry) ? now + Number(retry)*1000 : Date.parse(retry);
      for (const deadline of [until, maxAge ? now + Number(maxAge[1])*1000 : expires]) {
        if (Number.isSafeInteger(deadline)) state.hold = Math.max(state.hold || 0,deadline);
      }
      if (response.status === 200) {
        const date = Date.parse(headers.get('date'));
        const age = Number(headers.get('age') || 0)*1000;
        const limit = (key === 'gateways' ? 6 : 72) * hour;
        if (!(age >= 0 && age <= limit) || (headers.has('date') && !(date <= now + 300000 && now-date <= limit))) {
          await response.body?.cancel();
          throw Error('Source age');
        }
      }
      return response;
    }
  });
  return rows;
}
