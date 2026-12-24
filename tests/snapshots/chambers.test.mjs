import test from 'node:test';
import assert from 'node:assert/strict';
import { programs } from '../../scripts/atlas-data/contract.mjs';
import { chamberFields, projectBill, evidenceTTL } from '../../src/utils/chambers.js';
import { matchesCogc, resolveCogc } from '../../src/utils/snapshot.js';
import { samples, frozen as now } from './region.mjs';

function project({planet:p,sampledAt},prior) {
  const row = {...p,COGCPrograms:programs(p.COGCPrograms,p.NaturalId)};
  return {...row,...chamberFields(prior,row,projectBill(p.COGCUpkeeps),Date.parse(sampledAt))};
}
const js = project(samples[0]);
const gallus = project(samples[1]);
const inactive = project(samples[3]);
const construction = 'ADVERTISING_CONSTRUCTION';
const extraction = 'ADVERTISING_RESOURCE_EXTRACTION';

test('reduced public records at the sampled times, including consecutive Construction windows', () => {
  const r = resolveCogc(gallus,now);
  assert.equal(r.next.ProgramType,construction);
  assert.equal(r.upkeep,'Open');
  assert.deepEqual(r.bill.items.map(i => [i.Ticker,i.outstanding]),[['DW',30],['MCG',40],['PE',40],['RAT',20]]);
  const cutoff = Date.parse('2026-12-25T11:50:08.743Z');
  const change = Date.parse('2026-12-25T22:08:37.842Z');
  const due = Date.parse('2026-12-27T11:50:08.743Z');
  for (const [time,label] of [[now,'Open'],[cutoff-1,'Open'],[cutoff,'Due soon'],[change,'Due soon'],
    [due-1,'Due soon'],[due,'Overdue']]) {
    assert.equal(resolveCogc(gallus,time).upkeep,label);
    assert.equal(matchesCogc(gallus,construction,time),time < due);
  }
  assert.equal(resolveCogc(gallus,change).evidence.StartEpochMs,change);
  assert.equal(resolveCogc(gallus,due).status,'potential');
  const off = {...inactive,CurrentCOGCProgramEndTime:'2020-01-01T00:00:00Z'};
  assert.equal(resolveCogc(off,now).upkeep,'Inactive');
  assert.equal(resolveCogc(off,now).bill.state,'Overdue');
  assert.equal(matchesCogc(off,extraction,now),false);
  assert.equal(matchesCogc(off,null,now),false);
  const latest = project(samples[2],js);
  assert.equal(latest.ChamberEvidence.seen,Date.parse(samples[0].sampledAt));
  assert.equal(latest.UpkeepSeenAt,js.UpkeepSeenAt);
  assert.ok(matchesCogc(latest,extraction,now));
  assert.equal(resolveCogc(latest,js.ChamberEvidence.until).operating,'Operation unverified');
});

test('payment is independent, conservative and strictly projected', () => {
  const rows = gallus.COGCUpkeeps;
  const resolve = (bill,time=now) => resolveCogc({...gallus,COGCUpkeeps:bill},time);
  for (const patch of [{Amount:0},{Amount:-1},{Amount:1.2},{Amount:1e10},{CurrentAmount:null},
    {CurrentAmount:NaN},{CurrentAmount:-1},{CurrentAmount:Number.MAX_SAFE_INTEGER+1},{Ticker:'PE'},
    {DueDate:'2026-12-27T11:50:08.743'},{DueDate:'2026-02-30T00:00:00Z'},{DueDate:'2026-12-26T00:00:00Z'}]) {
    assert.equal(resolve([{...rows[0],...patch},...rows.slice(1)]).upkeep,'Unknown');
  }
  for (const bill of [null,{},undefined,[],rows.slice(1),[...rows,rows[0]]]) assert.equal(resolve(bill).upkeep,'Unknown');
  assert.deepEqual(projectBill(rows.map(r=>({...r,Company:'private'})).reverse()),rows);
  const paid = rows.map(r=>({...r,CurrentAmount:r.Amount+1}));
  assert.equal(resolve(paid).upkeep,'Funded');
  assert.equal(resolve(paid).bill.items[0].outstanding,0);
  assert.equal(resolve(paid,Date.parse(paid[0].DueDate)).upkeep,'Awaiting update');
  assert.equal(resolve([rows[0],...paid.slice(1)]).upkeep,'Open');
  assert.equal(resolveCogc({...gallus,CurrentCOGCProgram:'UNKNOWN'},now).eligible,true);
  assert.equal(resolveCogc({...gallus,CurrentCOGCProgram:'UNKNOWN',COGCPrograms:[]},now).status,'unknown');
  assert.equal(resolveCogc(gallus,now,now-evidenceTTL-1).stale,true);
  assert.equal(resolveCogc(gallus,now+evidenceTTL,now+evidenceTTL).stale,true);
});

test('retained inactivity expires without renewal, respects period, supersession and removal', () => {
  const p = {...inactive,COGCUpkeeps:[],CurrentCOGCProgram:null};
  const expiry = now+evidenceTTL;
  for (const current of [null,undefined,'UNKNOWN','INACTIVE']) {
    const fields = chamberFields(inactive,{...p,CurrentCOGCProgram:current},[],expiry-1);
    assert.equal(fields.ChamberEvidence.seen,now);
    assert.equal(resolveCogc({...p,...fields},expiry-1).status,'inactive');
    assert.ok(matchesCogc({...p,...fields},extraction,expiry));
  }
  const shortened = {...p,ChamberEvidence:{...p.ChamberEvidence,until:now+1},
    COGCPrograms:[{...p.COGCPrograms[0],EndEpochMs:now+1},{...p.COGCPrograms[1],StartEpochMs:now+1}]};
  assert.ok(matchesCogc(shortened,extraction,now+1));
  assert.deepEqual(chamberFields(p,{...p,HasChamberOfCommerce:false},[],now),{});
  assert.equal(chamberFields(p,{...p,PlanetId:'replacement'},[],now).ChamberEvidence,null);
  const active = {...inactive,CurrentCOGCProgram:extraction,
    CurrentCOGCProgramEndTime:new Date(p.COGCPrograms[0].EndEpochMs).toISOString()};
  const recovered = {...active,...chamberFields(inactive,active,inactive.COGCUpkeeps,now+1)};
  assert.ok(matchesCogc(recovered,extraction,now+1));
  assert.match(resolveCogc(recovered,now+1).reason,/outdated/);
  const crossed = recovered.COGCUpkeeps.map(r=>({...r,DueDate:new Date(now+2).toISOString()}));
  assert.equal(resolveCogc({...recovered,COGCUpkeeps:crossed},now+2).status,'potential');
});
