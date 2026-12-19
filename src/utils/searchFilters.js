import duchies from '../territories.json';

export const territories = {
  all: 'All systems',
  realm: 'Grand Duchy of Arclight',
  ...Object.fromEntries(Object.entries(duchies).map(([key, duchy]) => [key, duchy.name]))
};

export const facilities = {
  HasLocalMarket: 'Local market',
  HasWarehouse: 'Warehouse',
  HasShipyard: 'Shipyard',
  HasAdministrationCenter: 'Administration centre'
};

export function planetCode(result) {
  if (result.type === 'company_base') return result.planetNaturalId;
  return result.planetId || (result.type === 'planet' ? result.id : undefined);
}

export function hasFacilities(planet, fields) {
  return fields.every(field => planet?.[field] === true);
}

// Scope before expanding systems. Expanded planets follow the same path as
// direct planet hits, including the existing environmental filters.
export function scopeResults(results, { territory, facilities }, members, planetData) {
  if (territory === 'all' && !facilities.length) return results;
  const scoped = [];
  const seen = new Set();
  function addPlanet(result) {
    const key = result.systemId + '/' + planetCode(result);
    if (!seen.has(key)) scoped.push(result);
    seen.add(key);
  }
  for (const result of results) {
    const systemId = result.type === 'system' ? result.id : result.systemId;
    if (territory !== 'all') {
      const member = members.get(systemId);
      if (!member || (territory !== 'realm' && member.duchyKey !== territory)) continue;
    }
    if (result.type === 'system' && facilities.length) {
      for (const planet of planetData[systemId] || []) {
        addPlanet({ type: 'planet', id: planet.PlanetNaturalId, systemId });
      }
    } else if (result.type === 'planet') {
      addPlanet(result);
    } else {
      scoped.push(result);
    }
  }
  return scoped;
}

export const determinePlanetTier = (buildRequirements = []) => {
  // Distinct tickers; unknowns ignored
  const PENALTY = {
    SEA: 0,
    MCG: 0,
    BL:  1,
    INS: 1,
    HSE: 1,
    AEF: 1,
    MGC: 2,
    TSH: 2,
  };

  // De-duplicate tickers found in requirements
  const tickers = Array.from(new Set(
    (buildRequirements || [])
      .map(r => (r?.MaterialTicker || r?.Material || '').toUpperCase())
      .filter(Boolean)
  ));

  const totalPenalty = tickers.reduce((sum, t) => sum + (PENALTY[t] ?? 0), 0);
  const stars = Math.max(0, Math.min(3, 3 - totalPenalty));
  return stars; // 0..3
};
