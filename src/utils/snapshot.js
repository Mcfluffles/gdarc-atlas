export const normalizeName = s => (s || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export function formerNames(row, code, name, previous) {
  const names = new Map();
  for (const value of [...(row.Aliases || []), previous]) {
    const key = normalizeName(value);
    if (key && key !== normalizeName(code) && key !== normalizeName(name) && !names.has(key)) names.set(key, value);
  }
  return [...names.values()];
}

export function nameRank(code, name, aliases, query) {
  const keys = [normalizeName(code), normalizeName(name), ...(aliases || []).map(normalizeName)];
  const exact = keys.indexOf(query);
  if (exact >= 0) return Math.min(2, exact);
  if (keys[0].startsWith(query)) return 3;
  if (keys[1].startsWith(query)) return 4;
  return keys.some(key => key.includes(query)) ? 5 : Infinity;
}

export const escapeText = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const staleAfter = 30 * 86400000;
export const freshness = (row, now) => !row ? 'Unknown' : now - row.Timestamp > staleAfter ? 'Stale' : 'Recent';

function reportedEnd(value) {
  if (value == null || /^0001-01-01T00:00:00(\.0+)?Z?$/.test(value)) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value.slice(0,10)).toISOString().slice(0,10) !== value.slice(0,10)) return NaN;
  return Date.parse(value);
}

// The current fields are snapshot evidence, not a clock. Re-evaluate at every boundary.
export function resolveCogc(planet, now) {
  const active = new Map();
  let next, past;
  for (const row of planet.COGCPrograms || []) {
    const { StartEpochMs: start, EndEpochMs: end, ProgramType: type } = row;
    if (![start, end].every(v => Number.isSafeInteger(v) && Math.abs(v) <= 8640000000000000) || start >= end ||
        (type !== null && (typeof type !== 'string' || !type.trim()))) {
      return { status: 'uncertain', reason: 'Invalid interval' };
    }
    if (end <= now) {
      if (!past || past.EndEpochMs < end) past = row;
    } else if (start > now) {
      if (!next || next.StartEpochMs > start) next = row;
    } else if (start <= now && now < end) active.set(JSON.stringify([type, start, end]), row);
  }
  const current = planet.CurrentCOGCProgram;
  const end = reportedEnd(planet.CurrentCOGCProgramEndTime);
  const interval = active.values().next().value;
  const result = (status, reason, evidence = interval) => ({ status, reason, evidence, next, past });
  if (active.size > 1) return result('uncertain', 'Overlapping intervals', null);
  if (Number.isNaN(end)) return result('uncertain', 'Invalid reported end');
  if (interval) {
    if (end !== null && end !== interval.EndEpochMs) return result('uncertain', 'End mismatch');
    if (interval.ProgramType === null || interval.ProgramType === 'INACTIVE') {
      if (current === 'INACTIVE' || current === null) return result('inactive', 'No active program');
      return current === undefined ? result('unknown', 'Missing current report') : result('uncertain', 'Type mismatch');
    }
    if (planet.HasChamberOfCommerce === false) return result('uncertain', 'No chamber reported');
    if (planet.HasChamberOfCommerce !== true) return result('unverified', 'Missing chamber evidence');
    if (current == null) return end === null ? result('schedule', 'From schedule') : result('unverified', 'Missing current type');
    if (current === 'INACTIVE') return result('uncertain', 'Reported inactive');
    if (current !== interval.ProgramType) return result('uncertain', 'Type mismatch');
    if (end === null) return result('unverified', 'Missing reported end');
    return result('confirmed', 'Matching current report');
  }
  if (end > now) return result('uncertain', 'No matching interval');
  if (next) return result('scheduled', 'Scheduled · unconfirmed', next);
  if (past || (end !== null && end <= now)) return result('expired', 'Expired', past);
  return result('unknown', 'Insufficient evidence');
}

export function matchesCogc(planet, program, now, includeSchedule = false) {
  if (!planet.HasChamberOfCommerce) return false;
  if (program === 'ALL') return true;
  const r = resolveCogc(planet, now);
  return program === null ? r.status === 'inactive' : (r.status === 'confirmed' || (includeSchedule && r.status === 'schedule')) && r.evidence.ProgramType === program;
}

export function cogcSummary({ status, reason, evidence }) {
  const type = (evidence?.ProgramType || '').replace(/^ADVERTISING_/, '').replace(/_/g, ' ').toLowerCase();
  const name = type.charAt(0).toUpperCase() + type.slice(1);
  if (status === 'schedule' || status === 'confirmed') return name + (status === 'schedule' ? ' · From schedule' : ' · Confirmed');
  return reason;
}

export function cogcLabel({ status, reason, evidence }) {
  if (status === 'schedule') return cogcSummary({ status, evidence }) + ' · Current operation unconfirmed · ' +
    [evidence.StartEpochMs, evidence.EndEpochMs].map(ms => new Date(ms).toISOString()).join(' – ') + ' UTC';
  const date = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  const label = ['inactive', 'scheduled', 'expired'].includes(status) ? reason :
    status[0].toUpperCase() + status.slice(1) + (status === 'confirmed' ? '' : ' · ' + reason);
  if (!evidence) return label;
  const type = (evidence.ProgramType || '').replace(/^ADVERTISING_/, '').replace(/_/g, ' ').toLowerCase();
  return [label, type, date(evidence.StartEpochMs) + ' – ' + date(evidence.EndEpochMs) + ' UTC'].filter(Boolean).join(' · ');
}
