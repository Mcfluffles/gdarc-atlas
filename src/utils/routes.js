// Null means unchecked. Invalid input must never silently disable the filter.
export function shipVolume(value) {
  const text = String(value).trim();
  if (!text) return null;
  const n = Number(text);
  return /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(n) && n > 0 ? n : NaN;
}

const positive = n => Number.isFinite(n) && n > 0;
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;

export function jumpGraph(graph, network, volume = null) {
  const adjacency = new Map(Object.keys(graph.systems).filter(id => id !== 'rect1').map(id => [id, []]));
  for (const lane of graph.edges) {
    const { start, end } = lane;
    if (!adjacency.has(start) || !adjacency.has(end) || start === end) continue;
    adjacency.get(start).push({ from: start, to: end, lane });
    adjacency.get(end).push({ from: end, to: start, lane });
  }
  let eligible = 0;
  for (const pair of network?.pairs || []) {
    const [a, b] = pair.links;
    if (pair.warning || pair.links.some(g => g.OperationalState !== 'OPERATIONAL' || g.issues.length ||
      !adjacency.has(g.system.SystemId)) || a.system.SystemId === b.system.SystemId) continue;
    const limit = pair.links.every(g => positive(g.MaxShipVolume)) ? Math.min(a.MaxShipVolume, b.MaxShipVolume) : null;
    if (volume !== null && (!positive(volume) || limit === null || volume > limit)) continue;
    eligible++;
    for (const [board, arrive] of [[a, b], [b, a]]) {
      const from = board.system.SystemId, to = arrive.system.SystemId;
      adjacency.get(from).push({ from, to, board, arrive, pair, limit });
    }
  }
  for (const list of adjacency.values()) {
    list.sort((a, b) => order(a.to, b.to) || order(a.board?.GatewayId ?? '', b.board?.GatewayId ?? '')
      || order(a.lane?.id ?? '', b.lane?.id ?? '') || order(a.lane?.distance, b.lane?.distance));
  }
  return { adjacency, eligible };
}

// Finish each breadth-first layer before expanding it. A later arrival in
// the same layer may use fewer crossings. Keep its exact directed edge.
export function fewestJumps({ adjacency }, start, end, allowGateways = false) {
  if (!adjacency.has(start) || !adjacency.has(end)) return null;
  const visited = new Set();
  const previous = new Map();
  let layer = new Map([[start, 0]]);
  while (layer.size) {
    if (layer.has(end)) {
      const legs = [];
      for (let id = end; id !== start; id = previous.get(id).from) legs.push(previous.get(id));
      legs.reverse();
      const crossings = layer.get(end);
      return { legs, systems: [start, ...legs.map(l => l.to)], total: legs.length, crossings, ordinary: legs.length - crossings };
    }
    for (const id of layer.keys()) visited.add(id);
    const next = new Map();
    for (const [id, count] of layer) {
      for (const leg of adjacency.get(id)) {
        if (visited.has(leg.to) || (!allowGateways && leg.pair)) continue;
        const cost = count + (leg.pair ? 1 : 0);
        if (cost >= (next.get(leg.to) ?? Infinity)) continue;
        next.set(leg.to, cost);
        previous.set(leg.to, leg);
      }
    }
    layer = next;
  }
  return null;
}

export function compareJumps(model, start, end, available) {
  const conventional = fewestJumps(model, start, end);
  const assisted = available ? fewestJumps(model, start, end, true) : null;
  const savings = conventional && assisted ? conventional.total - assisted.total : null;
  return { conventional, assisted, savings };
}
