import { flags, pick } from '../../src/utils/releases.js';
import { tiers } from '../../scripts/atlas-data/contract.mjs';

export const instant = Date.parse('2026-12-24T06:00:00Z');

export function gateways(base, time, phase) {
  const rows = base.gateways.map(g => ({ ...g, Timestamp:new Date(time).toISOString() }));
  const [a,b] = ['GTW-ZIM-253','GTW-CJE-088'].map(code => rows.find(g => g.NaturalId === code));
  if (phase !== 'unlink') {
    for (const [g,partner] of [[a,b],[b,a]]) Object.assign(g,{
      LinkStatus:'ESTABLISHED', IncomingLinks:[partner.GatewayId], OutgoingLink:partner.GatewayId
    });
    if (phase === 'upkeep') b.OperationalState = 'UPKEEP_MISSING';
    if (phase === 'broken') a.IncomingLinks = [];
  }
  return rows;
}
function reports(p, row) {
  if (!row) return [];
  const report = { PlanetPopulationReportId:p.PlanetId, ReportTimestamp:new Date(row.Timestamp+1).toISOString(),
    SimulationPeriod:1, ExplorersGraceEnabled:row.ExplorersGrace };
  for (const t of tiers) {
    report['NextPopulation'+t] = row.Workforce[t].Population;
    report['PopulationDifference'+t] = 0;
    report['UnemploymentRate'+t] = 0;
    report['OpenJobs'+t] = row.Workforce[t].OpenJobs;
  }
  return [report];
}
export function daily(base,key,time) {
  return base.planets.map(p => {
    const join = {PlanetId:p.PlanetId,SystemId:p.SystemId,NaturalId:p.PlanetNaturalId,Name:p.PlanetName};
    if (key === 'population') return {...join,PopulationReports:reports(p,base.population[p.PlanetNaturalId])};
    return {...join, ...pick(p,flags), Timestamp:new Date(time).toISOString(),Resources:p.Resources,
      COGCUpkeeps:p.HasChamberOfCommerce ? ['DW','MCG','PE','RAT'].map(Ticker => ({
        Ticker, Amount:30, CurrentAmount:10, DueDate:new Date(time+86400000).toISOString()
      })) : [],
      CurrentCOGCProgram:p.CurrentCOGCProgram,CurrentCOGCProgramEndTime:p.CurrentCOGCProgramEndTime,
      COGCPrograms:p.COGCPrograms.map(i => ({Type:i.ProgramType,
        StartTime:new Date(i.StartEpochMs).toISOString(), EndTime:new Date(i.EndEpochMs).toISOString()}))};
  });
}
