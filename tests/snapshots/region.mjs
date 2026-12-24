// Offline browser audit only. Vary synthetic deadlines across the map and
// overlay the supplied reduced records. Never contact the live API.
import { readFileSync } from 'node:fs';
import { daily } from './fixtures.mjs';

export const samples = JSON.parse(readFileSync(new URL('chambers.json',import.meta.url)));
export const frozen = Date.parse(samples[1].sampledAt);

export function region(base) {
  const rows = daily(base,'planets',frozen);
  let i = 0;
  for (const p of rows.filter(r => r.HasChamberOfCommerce)) {
    const kind = i++ % 6;
    if (!kind) p.COGCUpkeeps = [];
    for (const m of p.COGCUpkeeps) {
      if (kind === 1 || kind === 2) m.CurrentAmount = m.Amount;
      m.DueDate = new Date(frozen+[0,-1,24,12,72,-1][kind]*3600000).toISOString();
    }
  }
  for (const {planet} of samples.slice(1)) {
    const row = rows.find(p => p.PlanetId === planet.PlanetId);
    Object.assign(row,planet,{COGCPrograms:[...row.COGCPrograms,...planet.COGCPrograms]});
  }
  return rows;
}
