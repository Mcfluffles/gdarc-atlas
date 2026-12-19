import { buildBorders } from './borders';
import duchies from '../territories.json';

function index(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const value = row[key];
    if (!map.has(value)) map.set(value, []);
    map.get(value).push(row);
  }
  return map;
}

export function mapIndex(universe, stars, svg) {
  const nodes = index(svg.querySelectorAll('[id]'), 'id');
  const sources = [
    ['prun_universe_data.json', universe],
    ['systemstars.json', stars]
  ].map(([file, rows]) => ({
    file, codes: index(rows, 'NaturalId'), ids: index(rows, 'SystemId')
  }));

  return { nodes, sources };
}

export function resolveSystems({ nodes, sources }, entries) {
  const errors = [];
  const members = new Map();
  for (const [code, assignments] of index(entries, 'code')) {
    const [entry] = assignments;
    if (assignments.length !== 1) {
      errors.push(`${code}: duplicate territory assignment`);
      continue;
    }
    if (!/^[A-Z]{2}-\d{3}$/.test(code) || code.slice(0, 2) !== entry.sector) {
      errors.push(`${code}: invalid code for sector ${entry.sector}`);
      continue;
    }
    const ids = sources.map(({ file, codes, ids }) => {
      const matches = codes.get(code) || [];
      if (matches.length !== 1) {
        errors.push(`${code}: ${file} has ${matches.length} matches, expected one`);
        return null;
      }
      const id = matches[0].SystemId;
      if (!id || ids.get(id).length !== 1) {
        errors.push(`${code}: ${file} missing or duplicate SystemId (${id})`);
        return null;
      }
      return id;
    });
    const [id, starId] = ids;
    if (!id || !starId) continue;
    if (id !== starId) {
      errors.push(`${code}: inconsistent SystemId, universe ${id} vs stars ${starId}`);
      continue;
    }
    const matches = nodes.get(id) || [];
    const [rect] = matches;
    if (matches.length !== 1 || rect.localName !== 'rect') {
      errors.push(`${code}: expected one SVG rect with id ${id}, found ${matches.length} nodes (${rect?.localName})`);
      continue;
    }
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(key => Number(rect.getAttribute(key)?.trim() || NaN));
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0 || rect.hasAttribute('transform')) {
      errors.push(`${code}: invalid SVG rectangle geometry for ${id}`);
      continue;
    }
    const [primary, enriched] = sources.map(source => source.ids.get(id)[0].SectorId);
    const sectorId = primary === enriched ? primary : null;
    members.set(id, { ...entry, sectorId, x: x + w / 2, y: y + h / 2, radius: Math.max(w, h) / 2 + 4 });
  }
  return { members, errors };
}

export function resolveTerritories(universe, stars, svg, definitions = duchies) {
  return resolveDuchies(mapIndex(universe, stars, svg), definitions);
}

export function resolveDuchies(data, definitions = duchies) {
  const entries = Object.entries(definitions).flatMap(([duchyKey, duchy]) =>
    Object.entries(duchy.sectors).flatMap(([sector, codes]) =>
      codes.map(code => ({ code, sector, duchyKey, duchy }))
    )
  );
  const { members, errors } = resolveSystems(data, entries);
  let borders = null;
  if (!errors.length) {
    try {
      borders = buildBorders(members, data.nodes);
    } catch (error) {
      errors.push(`Arclight borders: ${error.message}`);
    }
  }
  return { members, errors, borders };
}
