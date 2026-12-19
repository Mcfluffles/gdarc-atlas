import { polygonArea, polygonContains } from 'd3';
import records from '../specialTerritories.json';
import duchies from '../territories.json';
import { classifyEdges, parsePoints } from './borders';
import { resolveSystems } from './territories';

const assigned = new Set(Object.values(duchies).flatMap(d => Object.values(d.sectors).flat()));
const text = value => typeof value === 'string' && value.trim().length > 0;

function validRecord(record) {
  if (!record) return false;
  const { id, classification, codes, sector, sectorId, polygonId, name, shortName, status, description, caption } = record;
  if (![id, sector, sectorId, polygonId, name, shortName, status, description, caption].every(text) ||
      !/^[a-z][a-z0-9-]*$/.test(id) || Object.hasOwn(duchies, id) ||
      id === 'realm' || (record.source !== undefined && !/^https:\/\/[^\s]+$/.test(record.source)) ||
      !Array.isArray(codes) || !codes.length || !codes.every(text)) return false;
  switch (classification) {
    case 'neighbour': return record.polity === undefined || text(record.polity);
    case 'dependency': return text(record.authority) && text(record.relationship);
    case 'special': return text(record.label);
    default: return false;
  }
}

// A missing or incomplete assertion never invalidates the neighbour itself.
function claimFor(record) {
  const claim = record.claim;
  return text(claim?.name) && text(claim.claimant) && text(claim.description) ? claim : null;
}

export const claimLabel = records.filter(validRecord).map(claimFor).find(Boolean)?.name;

// Reserve legend space before the first camera fit, even while snapshots load.
export const legend = records.filter(validRecord).filter((r, i, all) =>
  all.findIndex(other => other.classification === r.classification) === i);

function polygon(record, data, systems, borders) {
  const frontier = borders?.frontier;
  if (!frontier || frontier.length < 4 || String(frontier[0]) !== String(frontier.at(-1)) ||
      !Number.isFinite(polygonArea(frontier)) || !polygonArea(frontier)) {
    throw new Error('Arclight frontier unavailable');
  }
  if (systems.size !== record.codes.length) throw new Error('system data incomplete');
  const matches = data.nodes.get(record.polygonId) || [];
  const [node] = matches;
  if (matches.length !== 1 || node.localName !== 'polygon' || node.hasAttribute('transform')) {
    throw new Error('expected one untransformed sector polygon');
  }
  const points = parsePoints(node.getAttribute('points'));
  const area = polygonArea(points);
  if (!Number.isFinite(area) || !area) throw new Error('invalid area');
  classifyEdges([{ id: record.polygonId, points }]); // Reject self-intersections.
  const ids = new Set();
  for (const { id, x, y } of systems.values()) {
    if (!polygonContains(points, [x, y]) || polygonContains(frontier, [x, y])) {
      throw new Error('system outside usable polygon');
    }
    ids.add(id);
  }
  for (const [id, nodes] of data.nodes) {
    if (id === 'rect1' || ids.has(id)) continue;
    for (const rect of nodes) {
      if (rect.localName !== 'rect') continue;
      const centre = ['x', 'y'].map((axis, i) =>
        +rect.getAttribute(axis) + rect.getAttribute(i ? 'height' : 'width') / 2);
      if (polygonContains(points, centre)) throw new Error('unexpected system inside polygon');
    }
  }
  return points;
}

export function resolveSpecial(data, { members, borders }, definitions = records) {
  const entries = new Map();
  const lookup = new Map();
  const errors = [];
  const assignments = [];
  for (const record of definitions) {
    if (!validRecord(record) || definitions.filter(r => r?.id === record.id).length !== 1) {
      errors.push('Invalid or duplicate designation');
      continue;
    }
    entries.set(record.id, { record, claim: claimFor(record), systems: new Map(), points: null });
    for (const code of record.codes) {
      if (assigned.has(code)) errors.push(code + ' already assigned to a duchy');
      else assignments.push({ code, sector: record.sector, record });
    }
  }
  const resolved = resolveSystems(data, assignments);
  errors.push(...resolved.errors);
  for (const [id, system] of resolved.members) {
    const { code, sectorId, record } = system;
    if (sectorId !== record.sectorId || members.has(id)) {
      errors.push(code + ' conflicting assignment or sector');
      continue;
    }
    entries.get(record.id).systems.set(code, { ...system, id });
    lookup.set(id, record);
  }
  for (const entry of entries.values()) {
    try {
      entry.points = polygon(entry.record, data, entry.systems, borders);
    } catch (error) {
      entry.warning = error.message;
      errors.push(entry.record.name + ' — ' + error.message);
    }
  }
  return { entries, lookup, errors };
}
