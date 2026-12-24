import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

export const paths = Object.freeze({
  systems: '/map/systems',
  stars: '/map/stars',
  categories: '/material/categories',
  materials: '/material',
  planets: '/planet/all_planets?include_resources=true&include_cogc_programs=true',
  sitecounts: '/planet/sitecount?include_non_player_sites=true',
  gateways: '/gateway',
  population: '/planet/all_planets?include_population_reports=true'
});

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function parse(bytes, name) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), (_, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw Error();
      return value;
    });
  } catch {
    throw Error(name + ': malformed JSON or non-finite number');
  }
}

async function limited(response, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw Error('decoded response exceeds limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export async function retrieve(key, { request = fetch, wait = sleep, limit } = {}) {
  if (!Object.hasOwn(paths, key)) throw Error('Unknown endpoint');
  const url = 'https://api.fnar.net' + paths[key];
  const maxBytes = limit ?? ({ population: 160, planets: 96 }[key] ?? 16) * 1024 ** 2;
  for (let attempt = 1; ; attempt++) {
    let response, bytes;
    try {
      response = await request(url, {
        method: 'GET', redirect: 'manual', credentials: 'omit',
        signal: AbortSignal.timeout(120_000), headers: { Accept: 'application/json' }
      });
      if (response.status === 200 && /^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type'))) {
        bytes = await limited(response, maxBytes);
      } else {
        await response.body?.cancel();
      }
    } catch (err) {
      if (attempt >= 3 || !(err instanceof TypeError || err.name === 'TimeoutError')) {
        throw Error(key + ': ' + (err.cause?.code || err.message));
      }
      await wait(1000 * attempt);
      continue;
    }
    if (bytes) {
      const rows = parse(bytes, key);
      if (!Array.isArray(rows) || !rows.length) throw Error(key + ': expected nonempty array');
      return { rows, metadata: {
        url, status: response.status, attempts: attempt, retrieved: new Date().toISOString(),
        count: rows.length, sha256: hash(bytes), decodedBytes: bytes.length
      } };
    }
    const retry = response.headers.get('retry-after');
    const delay = retry === null ? attempt * 1000 : /^\d+$/.test(retry)
      ? Number(retry) * 1000 : Math.max(0, Date.parse(retry) - Date.now());
    if (attempt >= 3 || ![408, 429, 500, 502, 503, 504].includes(response.status) || !(delay <= 30000)) {
      throw Error(key + ': HTTP ' + response.status + (response.ok ? ' expected JSON' : ''));
    }
    await wait(delay);
  }
}
