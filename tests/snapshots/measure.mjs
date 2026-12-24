// Exercise the actual bounded response reader and JSON parser with a
// generated feed. Prepare input in another process to exclude generation RSS.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseline } from '../../worker/candidate.mjs';
import { openStore } from '../../worker/store.mjs';
import { daily, instant } from './fixtures.mjs';

const path = process.argv[2];
if (path) {
  const rows = daily(baseline(),'population',instant);
  let remaining = 83153514 - JSON.stringify(rows).length;
  outer: for (let i=1; ; i++) {
    for (const r of rows) {
      const first = r.PopulationReports[0];
      if (!first) continue;
      const older = { ...first, PlanetPopulationReportId:first.PlanetPopulationReportId+'-'+i,
        ReportTimestamp:new Date(Date.parse(first.ReportTimestamp)-i*1000).toISOString() };
      remaining -= JSON.stringify(older).length + 1;
      if (remaining < 0) break outer;
      r.PopulationReports.push(older);
    }
  }
  writeFileSync(path,JSON.stringify(rows));
} else {
  const dir = mkdtempSync(join(tmpdir(),'atlas-bench-'));
  try {
    const file = join(dir,'input');
    if (spawnSync(process.execPath,[process.argv[1],file]).status) throw Error('Fixture generation');
    const start = Date.now();
    const store = await openStore(dir,baseline(),()=>instant);
    await store.initialize();
    const result = await store.refresh('population',{request:async () => new Response(readFileSync(file),
      {headers:{'content-type':'application/json'}})});
    store.db.close();
    console.log({result,bytes:statSync(file).size,wallMs:Date.now()-start,peakKiB:process.resourceUsage().maxRSS});
    if (result.outcome !== 'ok') process.exitCode = 1;
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
