import { unpackLayer, compatibility, digest, layers, requireValid, validateLayer } from './releases.js';

const hex = /^[a-f0-9]{64}$/;
async function read(name, limit, signal, expected) {
  const response = await fetch('/atlas-snapshots/' + name + '.json', {
    signal, redirect:'error', credentials:'omit', cache:expected ? 'default' : 'no-store'
  });
  requireValid(response.status === 200 && /^application\/json\b/i.test(response.headers.get('content-type')));
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > limit) { await reader.cancel(); throw Error('Oversized release'); }
    chunks.push(value);
  }
  const data = await new Blob(chunks).arrayBuffer();
  if (expected) requireValid(await digest(data) === expected);
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
}

// One session per bundled identity set. Discard the entire candidate on
// failure, including successful downloads from an incomplete generation.
export function session(base, commit) {
  const identity = compatibility(base);
  let last, pending, controller, stopped = false;
  async function poll() {
    controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const key = await identity;
      const m = await read('manifest',65536,controller.signal);
      const now = Date.now();
      requireValid(typeof m.paused === 'boolean' && Object.keys(m.layers).length === layers.length);
      requireValid(m.key === key && m.schema === 1 && Number.isSafeInteger(m.generation) && m.generation > 0 &&
        Number.isSafeInteger(m.issued) && Math.abs(m.issued-now) < 5*60000 &&
        Number.isSafeInteger(m.published) && m.published <= m.issued &&
        (!last || (m.issued >= last.manifest.issued && m.published >= last.manifest.published)));
      const next = { manifest:m };
      for (const name of layers) {
        const ref = m.layers[name], job = m.attempts[name];
        requireValid(['ok','pending','rollback','rejected'].includes(job.outcome));
        if (ref === null) {
          requireValid(job.outcome !== 'ok');
          continue;
        }
        requireValid(typeof ref.digest === 'string' && hex.test(ref.digest) &&
          Object.keys(ref).every(k => ['digest','oldest','newest','fetched','validated'].includes(k)) &&
          Number.isSafeInteger(ref.fetched) && Number.isSafeInteger(ref.validated) &&
          ref.newest <= ref.fetched && ref.fetched <= ref.validated && ref.validated <= m.published);
        if (job.outcome === 'ok') requireValid(job.checked === ref.digest &&
          Number.isSafeInteger(job.success) && job.success >= ref.fetched && job.success <= m.issued);
        if (last?.manifest.layers[name]?.digest === ref.digest) {
          next[name] = last[name];
          requireValid(ref.oldest === next[name].oldest && ref.newest === next[name].newest);
          continue;
        }
        const body = await read(ref.digest,16*1024**2,controller.signal,ref.digest);
        requireValid(body.key === key && body.schema === 1 && body.layer === name);
        const data = unpackLayer(body);
        const result = validateLayer(name,data,base,ref.fetched);
        requireValid(result.oldest === ref.oldest && result.newest === ref.newest);
        if (result.network) for (const g of result.network.entries) g.RetrievedAt = new Date(ref.fetched).toISOString();
        next[name] = { ...result, data };
      }
      if (!stopped) { last = next; commit(next); }
    } catch {
      if (!stopped) commit({ ...last, offline:true });
    } finally { clearTimeout(timer); }
  }
  return {
    check() {
      if (!pending && !stopped) pending = poll().finally(() => { pending = null; });
      return pending;
    },
    stop() { stopped = true; controller?.abort(); }
  };
}
