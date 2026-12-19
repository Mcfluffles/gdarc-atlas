import { polygonArea, polygonContains } from 'd3';

// Local edits to Taiyi's drawing only. Match the neighbours on both sides
// even when a ring starts in the middle of the edit or runs backwards.
const crossing = [833.54945, -93.75];
const corner = [822.72413, -93.75];
const repairs = {
  // AM / UQ / OF: remove the crossing and meet the OF corner.
  'sector-39': { from: corner, to: [806.48616, -84.375], before: [crossing], after: [] },
  'sector-41': { from: [838.96211, -103.125], to: [833.54945, -75], before: [crossing], after: [corner] },
  // AM / HM / OF and SL / OF / UQ: fill the two triangular gaps.
  'sector-38': { from: [768.59755, -75], to: [746.94691, -75], before: [], after: [[757.77223, -56.25]] },
  'sector-40': { from: [887.67604, -131.25], to: [882.26338, -140.625], before: [], after: [[876.85072, -131.25]] }
};

export function parsePoints(value) {
  const tokens = (value || '').trim().split(/\s*,\s*|\s+/);
  if (tokens.length % 2 || tokens.some(t => !t || !Number.isFinite(Number(t)))) {
    throw new Error('invalid polygon coordinates');
  }
  const points = [];
  for (let i = 0; i < tokens.length; i += 2) points.push([+tokens[i], +tokens[i + 1]]);
  if (String(points[0]) === String(points[points.length - 1])) points.pop();
  if (points.length < 3 || new Set(points.map(String)).size !== points.length) {
    throw new Error('expected at least three distinct vertices without repetitions');
  }
  return points;
}

export function repairJunction(id, points) {
  const rule = repairs[id];
  if (!rule) return points.slice();
  const { from, to, before, after } = rule;
  const near = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 0.000001);
  for (const ring of [points, points.slice().reverse()]) {
    const start = ring.findIndex(p => near(p, from));
    if (start < 0) continue;
    const rotated = ring.slice(start).concat(ring.slice(0, start));
    for (const middle of [before, after]) {
      const match = [from, ...middle, to];
      if (match.every((p, i) => rotated[i] && near(rotated[i], p))) {
        return [from, ...after, to, ...rotated.slice(match.length)];
      }
    }
  }
  throw new Error('junction neighbours changed, review the display repair');
}

const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

// Shared endpoints are legal, overlapping segments and T contacts are not.
function intersects({ a, b }, { a: c, b: d }) {
  for (const i of [0, 1]) {
    if (Math.max(a[i], b[i]) < Math.min(c[i], d[i]) ||
        Math.max(c[i], d[i]) < Math.min(a[i], b[i])) return false;
  }
  for (const [p, q] of [[a, b], [b, a]]) {
    for (const [r, s] of [[c, d], [d, c]]) {
      if (String(p) === String(r)) {
        return cross(p, q, s) === 0 && (q[0] - p[0]) * (s[0] - p[0]) + (q[1] - p[1]) * (s[1] - p[1]) > 0;
      }
    }
  }
  return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

export function classifyEdges(sectors) {
  const index = new Map();
  for (const sector of sectors) {
    const { points } = sector;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const key = [String(a), String(b)].sort().join('|');
      const edge = index.get(key);
      if (!edge) {
        index.set(key, { a, b, owners: [sector], kind: 'frontier' });
      } else {
        // Rings have consistent winding, so neighbours must traverse in opposite directions.
        if (edge.owners.length !== 1 || edge.owners[0] === sector || String(edge.a) !== String(b)) {
          throw new Error(`ambiguous ownership at ${key} in ${sector.id}`);
        }
        edge.kind = edge.owners[0].duchy === sector.duchy ? 'sector' : 'ducal';
        edge.owners.push(sector);
      }
    });
  }
  const edges = [...index.values()];
  for (let i = 0; i < edges.length; i++) {
    for (let j = 0; j < i; j++) {
      if (intersects(edges[i], edges[j])) {
        throw new Error(`crossing or overlap near ${edges[i].a} and ${edges[j].a}`);
      }
    }
  }
  return edges;
}

// Walk actual segments, starting open chains at junctions before tracing cycles.
function trace(edges, kind) {
  const unused = new Set(edges.filter(edge => edge.kind === kind));
  const adjacent = new Map();
  for (const edge of unused) {
    for (const key of [String(edge.a), String(edge.b)]) {
      if (!adjacent.has(key)) adjacent.set(key, []);
      adjacent.get(key).push(edge);
    }
  }
  const lines = [];
  function walk(point, edge) {
    const line = [point];
    while (edge && unused.delete(edge)) {
      point = String(point) === String(edge.a) ? edge.b : edge.a;
      line.push(point);
      const next = adjacent.get(String(point));
      edge = next.length === 2 ? next.find(e => unused.has(e)) : null;
    }
    lines.push(line);
  }
  for (const edge of unused) {
    const end = [edge.a, edge.b].find(p => adjacent.get(String(p)).length !== 2);
    if (end) {
      if (kind === 'frontier') throw new Error(`broken or branching perimeter at ${end}`);
      walk(end, edge);
    }
  }
  for (const edge of unused) walk(edge.a, edge);
  return lines;
}

export function buildBorders(members, nodes) {
  const groups = new Map();
  for (const member of members.values()) {
    const { sector, sectorId, duchy } = member;
    if (!sectorId || (groups.has(sector) && groups.get(sector).id !== sectorId)) {
      throw new Error(`${member.code}: missing or inconsistent SectorId for ${sector}`);
    }
    if (groups.has(sector) && groups.get(sector).duchy !== duchy) {
      throw new Error(`${sector} belongs to multiple duchies`);
    }
    if (!groups.has(sector)) groups.set(sector, { sector, id: sectorId, duchy, systems: [] });
    groups.get(sector).systems.push(member);
  }
  const sectors = [...groups.values()];
  if (sectors.length !== 9) throw new Error(`expected nine complete sectors, found ${sectors.length}`);
  if (new Set(sectors.map(s => s.id)).size !== sectors.length) {
    throw new Error('multiple sectors reference the same polygon');
  }
  for (const group of sectors) {
    const { sector, id, systems } = group;
    try {
      const matches = nodes.get(id) || [];
      const [node] = matches;
      if (matches.length !== 1 || node.localName !== 'polygon' || node.hasAttribute('transform')) {
        throw new Error(`expected one untransformed polygon, found ${matches.length} matching IDs`);
      }
      const points = repairJunction(id, parsePoints(node.getAttribute('points')));
      const area = polygonArea(points);
      if (!Number.isFinite(area) || !area) throw new Error('degenerate polygon');
      group.points = area > 0 ? points : points.reverse();
      for (const { code, x, y } of systems) {
        if (!polygonContains(points, [x, y])) throw new Error(`${code} lies outside its sector`);
      }
    } catch (error) {
      throw new Error(`${sector} (${id}): ${error.message}`);
    }
  }
  const edges = classifyEdges(sectors);
  const loops = trace(edges, 'frontier');
  if (loops.length !== 1) throw new Error(`expected one perimeter, found ${loops.length} loops (gap or disconnected sectors)`);
  const [frontier] = loops;
  const area = sectors.reduce((sum, s) => sum + polygonArea(s.points), 0);
  if (Math.abs(area - Math.abs(polygonArea(frontier))) > 1e-6) throw new Error('sector area differs from perimeter');
  return { sectors, edges, frontier, ducal: trace(edges, 'ducal'), sector: trace(edges, 'sector') };
}
