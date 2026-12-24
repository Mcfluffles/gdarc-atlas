import { reportedEnd, projectBill, distinctPeriods, explicit, evidenceTTL, dueSoon } from './chambers.js';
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

export const programName = type => type === null ? 'No program' :
  type.replace(/^ADVERTISING_/, '').replace(/_/g,' ').toLowerCase().replace(/\b\w/g,c => c.toUpperCase());
export const utc = ms => new Date(ms).toISOString().slice(0,16).replace('T',' ') + ' UTC';
export const urgency = ['Inactive','Overdue','Due soon','Unknown','Awaiting update','Open','Funded'];

function upkeep(rows, now) {
  const bill = projectBill(rows);
  if (!bill?.length) return { state:'Unknown', items:[] };
  const items = bill.map(r => ({...r, outstanding:Math.max(0,r.Amount-r.CurrentAmount)}));
  const due = Date.parse(items[0].DueDate);
  const short = items.some(r => r.outstanding);
  const state = due <= now ? (short ? 'Overdue' : 'Awaiting update') :
    !short ? 'Funded' : due-now <= dueSoon ? 'Due soon' : 'Open';
  return {items,due,state};
}

// Interval selection and payment never imply that a bonus is running.
export function resolveCogc(p, now, fetched) {
  const rows = p.COGCPrograms || [];
  const invalid = rows.some(r => !r || ![r.StartEpochMs,r.EndEpochMs].every(v =>
    Number.isSafeInteger(v) && Math.abs(v) <= 8640000000000000) || r.StartEpochMs >= r.EndEpochMs ||
    (r.ProgramType !== null && (typeof r.ProgramType !== 'string' || !r.ProgramType.trim())));
  const periods = invalid ? [] : distinctPeriods(rows);
  const active = periods.filter(r => r.StartEpochMs <= now && now < r.EndEpochMs);
  const interval = active.length === 1 ? active[0] : null;
  const future = periods.filter(r => r.StartEpochMs > now);
  const next = future.length > 1 && future[0].StartEpochMs === future[1].StartEpochMs ? null : future[0];
  const past = periods.filter(r => r.EndEpochMs <= now).sort((a,b) => b.EndEpochMs-a.EndEpochMs)[0];
  const current = explicit(p.CurrentCOGCProgram);
  const end = reportedEnd(p.CurrentCOGCProgramEndTime);
  const last = p.ChamberEvidence;
  const receipt = last?.seen;
  const expires = Math.min(receipt + evidenceTTL,last?.until ?? Infinity,
    last?.type === 'INACTIVE' ? Infinity : last?.end ?? Infinity);
  const credible = last?.source === 'FNAR' && receipt > 0 && receipt <= now && now < expires &&
    (last.until == null ? !interval || interval.StartEpochMs <= receipt :
      interval?.StartEpochMs === last.start && interval?.EndEpochMs === last.until);
  const inactive = current === 'INACTIVE' || (!current && credible && last.type === 'INACTIVE');
  const bill = upkeep(p.COGCUpkeeps,now);
  const source = Date.parse(p.COGCObservedAt || p.Timestamp);
  const stale = now-fetched > evidenceTTL || now-source > staleAfter ||
    (p.UpkeepSeenAt != null && now-p.UpkeepSeenAt >= evidenceTTL);
  const type = interval?.ProgramType;
  const historical = end !== null ? end <= now :
    last?.type === current && last?.until != null && last.until <= now;
  const matched = credible && last.type === type && last.end === interval?.EndEpochMs;
  const operating = inactive ? (current ? 'Reported inactive' : 'Last reported inactive') :
    matched ? 'Active report in this period' : 'Operation unverified';
  function result(status,reason,eligible=false) {
    return {status,reason,eligible,program:type,evidence:interval,next,past,bill,operating,
      upkeep:inactive ? 'Inactive' : bill.state, stale, source, fetched, now, last, billSeen:p.UpkeepSeenAt};
  }
  if (!p.HasChamberOfCommerce) return result('absent','No chamber');
  if (inactive) return result('inactive',operating);
  if (invalid) return result('uncertain','Invalid interval');
  if (active.length > 1) return result('uncertain','Overlapping periods: ' +
    active.map(r => programName(r.ProgramType)+' to '+utc(r.EndEpochMs)).join(' / '));
  if (Number.isNaN(end)) return result('uncertain','Invalid reported end');
  if (!interval) {
    if (end > now && current && !next) return result('uncertain',programName(current)+' reported without a matching period');
    if (next) return result('scheduled','Upcoming');
    return past || historical ? result('expired','Expired') : result('unknown','Unknown');
  }
  const report = historical ? null : current || (credible ? last.type : null);
  const reported = historical ? null : end ?? (!current && credible ? last.end : null);
  if ((report && report !== type && type !== 'UNKNOWN') || (reported && reported !== interval.EndEpochMs))
    return result('uncertain',programName(type)+' to '+utc(interval.EndEpochMs)+' vs '+
      (report ? programName(report) : 'reported end')+(reported ? ' to '+utc(reported) : ''));
  if (type === 'UNKNOWN' || type === 'INACTIVE') return result('unknown','Unknown');
  if (bill.state === 'Overdue' && !(matched && receipt >= bill.due))
    return result('potential','Potentially inactive');
  if (type === null) return result('empty','No program',true);
  return result('selected',bill.state === 'Overdue' ? 'Later active report · bill may be outdated' : operating,true);
}

export function matchesProgram(r, program) {
  return !!r && r.status !== 'absent' && (program === 'ALL' || (r.eligible && r.program === program));
}

export function matchesCogc(planet, program, now) {
  return matchesProgram(resolveCogc(planet,now),program);
}

export function cogcSummary(r) {
  if (r.status === 'selected') return programName(r.program);
  if (r.status === 'potential') return programName(r.program)+' · '+r.reason;
  if (r.status === 'inactive') return 'Inactive';
  if (r.status === 'uncertain') return 'Needs review';
  return r.reason;
}

export function cogcLabel(r) {
  return [cogcSummary(r),r.status === 'uncertain' && r.reason,
    r.evidence && ((!r.eligible && r.status !== 'potential' ? programName(r.program)+' · ' : '')+utc(r.evidence.StartEpochMs)+' – '+utc(r.evidence.EndEpochMs)),
    r.next && 'Next · '+programName(r.next.ProgramType)+' · '+utc(r.next.StartEpochMs),
    r.status !== 'absent' && 'Upkeep · '+r.upkeep, r.bill.due && 'Due '+utc(r.bill.due), r.stale && 'Stale'].filter(Boolean).join(' · ');
}
