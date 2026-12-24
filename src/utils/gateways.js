// Both the operator and browser resolve evidence against the Atlas being displayed.
const compare = (a, b) => a.GatewayId < b.GatewayId ? -1 : a.GatewayId > b.GatewayId ? 1 : 0;

export function gatewayNetwork(rows, systems, planets) {
  if (!Array.isArray(rows) || !rows.length) throw Error('Empty Gateway snapshot');
  const hosts = new Map(), locations = new Map(), byId = new Map(), codes = new Set();
  const bySystem = new Map(), pairs = [], anomalies = [];
  for (const system of systems) {
    if (hosts.has(system.SystemId) || locations.has(system.NaturalId)) throw Error('Duplicate system ' + system.SystemId);
    hosts.set(system.SystemId, system);
    locations.set(system.NaturalId, { system });
  }
  for (const planet of planets) {
    if (locations.has(planet.PlanetNaturalId)) throw Error('Duplicate location ' + planet.PlanetNaturalId);
    locations.set(planet.PlanetNaturalId, { system: hosts.get(planet.SystemId), planet });
  }
  for (const row of [...rows].sort(compare)) {
    const { GatewayId: id, NaturalId, LocationNaturalId, IncomingLinks, Timestamp } = row;
    const host = locations.get(LocationNaturalId);
    if (![id, NaturalId, row.Name, LocationNaturalId, row.OperationalState].every(s => typeof s === 'string' && s.trim())
      || !Number.isFinite(Date.parse(Timestamp))
      || ['Established', 'LinkEstablished', 'RetrievedAt', 'UpgradeCreated'].some(key =>
        row[key] != null && !Number.isFinite(Date.parse(row[key])))
      || ['OutgoingLink', 'LinkStatus', 'UpgradeStatus'].some(key => row[key] != null && typeof row[key] !== 'string')
      || (IncomingLinks != null && (!Array.isArray(IncomingLinks) || IncomingLinks.some(v => typeof v !== 'string')))) {
      throw Error('Malformed installation ' + id);
    }
    if (!host?.system || (row.SystemId && row.SystemId !== host.system.SystemId)) throw Error(id + ': invalid host ' + LocationNaturalId);
    if (byId.has(id) || codes.has(NaturalId)) throw Error('Duplicate installation ' + id + ' ' + NaturalId);
    codes.add(NaturalId);
    const entry = { ...row, ...host, status: 'Unconfirmed', issues: [] };
    byId.set(id, entry);
    const key = host.system.SystemId;
    if (!bySystem.has(key)) bySystem.set(key, []);
    bySystem.get(key).push(entry);
  }
  const entries = [...byId.values()];
  for (const g of entries) {
    const target = byId.get(g.OutgoingLink);
    for (const source of g.IncomingLinks ?? []) {
      if (source === g.GatewayId || byId.get(source)?.OutgoingLink !== g.GatewayId) g.issues.push('Conflicting incoming ' + source);
    }
    if (g.OutgoingLink == null) {
      if (g.LinkStatus === 'UNLINKED' && !g.issues.length) g.status = 'Unlinked';
      else g.issues.push('No verified outgoing state');
    } else if (!target || target === g) g.issues.push('Invalid target ' + g.OutgoingLink);
    else {
      if (g.LinkStatus !== 'ESTABLISHED') g.issues.push('Outgoing status conflict');
      if (target.OutgoingLink !== g.GatewayId) g.issues.push('No reciprocal reference');
      if (target.IncomingLinks != null && !target.IncomingLinks.includes(g.GatewayId)) g.issues.push('Missing from destination incoming list');
    }
  }
  const groups = new Map();
  for (const g of entries) {
    const other = byId.get(g.OutgoingLink);
    if (!other || g.issues.length || g.status === 'Unlinked') continue;
    if (other.issues.length) {
      g.issues.push('Partner evidence conflicts');
      continue;
    }
    if (compare(g, other) >= 0) continue;
    const [sourceSysId, targetSysId] = [g.system.SystemId, other.system.SystemId].sort();
    const key = JSON.stringify([sourceSysId, targetSysId]);
    const offset = groups.get(key) || 0;
    groups.set(key, offset + 1);
    g.status = other.status = 'Established';
    pairs.push({ sourceSysId, targetSysId, links: [g, other], offset,
      warning: [g, other].some(end => end.OperationalState !== 'OPERATIONAL') });
  }
  for (const g of entries) if (g.issues.length) anomalies.push({ id: g.GatewayId, issues: g.issues });
  const count = state => entries.filter(g => g.OperationalState === state).length;
  const counts = {
    installations: entries.length, systems: bySystem.size,
    directions: entries.filter(g => g.LinkStatus === 'ESTABLISHED' && g.OutgoingLink).length,
    pairs: pairs.length, unlinked: entries.filter(g => g.status === 'Unlinked').length,
    unconfirmed: anomalies.length, construction: count('UNDER_CONSTRUCTION'), upkeep: count('UPKEEP_MISSING'),
    impairedPairs: pairs.filter(p => p.warning).length
  };
  return { byId, bySystem, entries, pairs, counts, anomalies };
}

const conditions = new Map(Object.entries({
  OPERATIONAL: 'Operational', UNDER_CONSTRUCTION: 'Under construction', UPKEEP_MISSING: 'Upkeep missing'
}));
export const condition = state => conditions.get(state) || 'Unknown condition';
