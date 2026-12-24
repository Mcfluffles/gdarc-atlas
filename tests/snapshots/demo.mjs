import { region } from './region.mjs';
import { baseline } from '../../worker/candidate.mjs';
import { openStore } from '../../worker/store.mjs';
import { gateways,daily } from './fixtures.mjs';

const phase = process.argv[2];
if (!['unlink','active','upkeep','broken','planets','population'].includes(phase) ||
    !process.env.DEMO_DIR || process.env.RAILWAY_SERVICE_ID) throw Error('Local demo only');
const base = baseline();
const store = await openStore(process.env.DEMO_DIR, base);
await store.initialize();
const key = ['planets','population'].includes(phase) ? phase : 'gateways';
const rows = key === 'gateways' ? gateways(base,Date.now(),phase) : phase === 'planets' ? region(base) : daily(base,key,Date.now());
console.log(await store.refresh(key,{request:async () => Response.json(rows)}));
console.log(store.status().generation);
store.db.close();
