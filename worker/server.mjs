import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseline } from './candidate.mjs';
import { openStore } from './store.mjs';
import { layers } from '../src/utils/releases.js';

export function listener(store) {
  return createServer((req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    const error = code => res.writeHead(code).end('{}');
    if (!['GET','HEAD'].includes(req.method)) return error(405);
    try {
      if (req.url === '/health') return res.end('{"ok":true}');
      if (req.url === '/atlas-snapshots/manifest.json') return res.end(JSON.stringify(store.manifest()));
      const match = /^\/atlas-snapshots\/([a-f0-9]{64})\.json$/.exec(req.url);
      if (!match) return error(404);
      const body = store.file(match[1]);
      res.setHeader('Cache-Control','public, max-age=31536000, immutable');
      res.end(body);
    } catch { error(404); }
  });
}

async function run([action='serve', name]) {
  const dir = process.env.SNAPSHOT_DIR || '/data';
  const store = await openStore(dir,baseline());
  if (action !== 'tick' && action !== 'status' && await store.initialize() === 'busy') throw Error();
  if (action === 'serve') {
    const server = listener(store);
    server.listen(Number(process.env.PORT || 9090),'::');
    // A separate process releases the large population heap after each job
    // and keeps reads isolated from the uncommitted writer transaction.
    if (process.env.SNAPSHOT_ENABLED === 'true') {
      let child;
      const poll = () => {
        if (child || !store.due()) return;
        child = spawn(process.execPath,[process.argv[1],'tick'],{stdio:'inherit'});
        child.once('exit', () => { child = null; });
      };
      setInterval(poll,60000);
      poll();
    }
    return;
  }
  if (action === 'status') console.log(JSON.stringify(store.status()));
  else if (['refresh','dry-run','tick'].includes(action)) {
    const keys = action === 'tick' ? [store.due()].filter(Boolean) : name ? [name] : layers;
    for (const key of keys) {
      const start = Date.now();
      const result = await store.refresh(key,{scheduled:action==='tick', dry:action==='dry-run'});
      console.log(JSON.stringify({layer:key,result,elapsedMs:Date.now()-start,peakKiB:process.resourceUsage().maxRSS}));
      if (result.outcome !== 'ok') process.exitCode = 1;
    }
  } else if (await store.command(action,name) === 'busy') throw Error();
  store.db.close();
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch(() => { console.error('Snapshot operation failed or writer busy'); process.exitCode = 1; });
}
