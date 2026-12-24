// Only these projected fields may cross the daily publication boundary.
export const materials = ['DW', 'MCG', 'PE', 'RAT'];
export const evidenceTTL = 48 * 3600000;
export const dueSoon = 48 * 3600000;

export function reportedEnd(value) {
  if (value == null || /^0001-01-01T00:00:00(\.0+)?Z?$/.test(value)) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value.slice(0,10)).toISOString().slice(0,10) !== value.slice(0,10)) return NaN;
  return Date.parse(value);
}

// [] = unavailable, null = unusable. Never partially credit a bill.
export function projectBill(rows) {
  if (rows == null || (Array.isArray(rows) && !rows.length)) return [];
  if (!Array.isArray(rows) || rows.length !== materials.length) return null;
  const result = [];
  for (const Ticker of materials) {
    const row = rows.find(r => r?.Ticker === Ticker);
    const due = reportedEnd(row?.DueDate);
    if (!row || !(due > 0) || !Number.isSafeInteger(row.Amount) || row.Amount <= 0 || row.Amount > 1000000 ||
        !Number.isSafeInteger(row.CurrentAmount) || row.CurrentAmount < 0) return null;
    const DueDate = new Date(due).toISOString();
    if (result.length && result[0].DueDate !== DueDate) return null;
    result.push({ Ticker, Amount:row.Amount, CurrentAmount:row.CurrentAmount, DueDate });
  }
  return result;
}

export const explicit = type => type && type !== 'UNKNOWN' ? type : null;
export const distinctPeriods = rows => [...new Map(rows.map(r =>
  [JSON.stringify([r.StartEpochMs,r.EndEpochMs,r.ProgramType]),r])).values()]
  .sort((a,b) => a.StartEpochMs-b.StartEpochMs || a.EndEpochMs-b.EndEpochMs ||
    String(a.ProgramType).localeCompare(String(b.ProgramType)));

function observation(p, seen) {
  const type = explicit(p.CurrentCOGCProgram);
  if (!type || !p.HasChamberOfCommerce) return null;
  const end = reportedEnd(p.CurrentCOGCProgramEndTime);
  const periods = distinctPeriods(p.COGCPrograms || []).filter(r =>
    seen !== null ? r.StartEpochMs <= seen && seen < r.EndEpochMs : r.EndEpochMs === end);
  const period = periods.length === 1 ? periods[0] : null;
  return { type, end, start:period?.StartEpochMs ?? null, until:period?.EndEpochMs ?? null,
    seen, source:seen === null ? 'Legacy' : 'FNAR' };
}

// A generic planet report cannot renew a chamber receipt. Preserve even an
// undated legacy report as history, without giving it a fresh lifetime.
export function chamberFields(old, next, bill, now) {
  if (!next.HasChamberOfCommerce) return {};
  const prior = old?.HasChamberOfCommerce && old.PlanetId === next.PlanetId ? old : {};
  const last = prior.ChamberEvidence || observation(prior,null);
  const current = observation(next,now);
  const repeated = current && last && current.type === last.type &&
    (current.end === last.end || current.end == null || (current.type === 'INACTIVE' && current.end !== current.until) ||
      (last.end == null && current.end === last.until));
  const ChamberEvidence = !current || repeated ? last : current;
  const same = JSON.stringify(bill) === JSON.stringify(prior.COGCUpkeeps);
  return { COGCUpkeeps:bill, UpkeepSeenAt:bill.length ? (same ? prior.UpkeepSeenAt ?? now : now) : null,
    ChamberEvidence };
}
