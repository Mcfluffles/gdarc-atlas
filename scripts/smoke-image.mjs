// Run from the repository root with Node 24 and a local Docker daemon.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { Script } from 'node:vm';
import { gunzipSync, zstdDecompressSync } from 'node:zlib';

const image = process.argv[2];
assert(image, 'Usage: node scripts/smoke-image.mjs IMAGE');
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const snapshots = [
  'planet_data', 'prun_universe_data', 'systemstars', 'graph_data',
  'material_data', 'gateways', 'population_data', 'plots_data',
].map(name => '/' + name + '.json');
const design = [
  '/gdds/gdds-v1.css',
  ...['CormorantGaramond400.woff', 'CormorantGaramond700.woff', 'DMSans400.woff',
    'CormorantGaramond-OFL.txt', 'DMSans-OFL.txt'].map(file => '/gdds/assets/' + file),
];
const shield = '/heraldry/ArclightEscutcheon.webp';
const map = '/PrUn_universe_map_normalized.svg';
const hashed = /^\/static\/(js|css)\/[\w-]+\.[a-f0-9]{8,}(\.chunk)?\.(js|css)$/;

function request(port, path, headers) {
  return new Promise((resolve, reject) => {
    const req = get({ host: '127.0.0.1', port, path, headers }, res => {
      const parts = [];
      res.on('data', chunk => parts.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('Timeout: ' + path)));
  });
}

async function verify(port, tree) {
  async function asset(path, type, encoding, host = 'atlas.gdarc.space') {
    const { status, headers, body } = await request(port, path, { host, 'accept-encoding': encoding || 'identity' });
    assert.equal(status, 200, path);
    assert.equal(headers['content-type']?.split(';')[0], type, path);
    assert.equal(headers['cache-control'], hashed.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache', path);
    assert.equal(headers['content-encoding'], encoding, path);
    assert(body.length, path);
    if (!encoding) return body;
    assert.match(headers.vary, /Accept-Encoding/i, path);
    const decoded = encoding === 'gzip' ? gunzipSync(body) : zstdDecompressSync(body);
    if (path === '/planet_data.json' || path === '/gateways.json') {
      assert(body.length < decoded.length);
      console.log(encoding, body.length, 'bytes on wire,', decoded.length, 'decoded');
    }
    return decoded;
  }

  const html = (await asset('/', 'text/html', 'gzip', 'healthcheck.railway.app')).toString();
  assert.match(html, /<title>The Grand Ducal Atlas<\/title>/);
  assert(html.includes('href="/gdds/gdds-v1.css"'));
  for (const path of design) {
    const type = { css: 'text/css', woff: 'font/woff', txt: 'text/plain' }[path.split('.').pop()];
    assert((await asset(path, type)).equals(readFileSync('public' + path)), path);
  }
  const entries = [...html.matchAll(/(?:src|href)="(\/static\/[^"]+)"/g)].map(match => match[1]);
  for (const extension of ['.js', '.css']) {
    assert(entries.some(path => path.endsWith(extension)), 'Missing page reference to ' + extension);
  }
  const manifest = JSON.parse(await asset('/asset-manifest.json', 'application/json'));
  const bundles = Object.values(manifest.files).filter(path => path !== '/index.html');
  for (const path of entries) assert(bundles.includes(path), path);
  for (const path of bundles) {
    assert.match(path, hashed);
    const js = path.endsWith('.js');
    const code = (await asset(path, js ? 'text/javascript' : 'text/css', 'gzip')).toString();
    if (js) new Script(code, { filename: path });
    else assert.match(code, /\.unified-search-container\s*\{/);
  }

  const icons = JSON.parse(await asset('/manifest.json', 'application/json', 'gzip')).icons.map(icon => '/' + icon.src);
  for (const path of [...icons, shield, map, ...snapshots]) {
    const type = { png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', json: 'application/json' }[path.split('.').pop()];
    const source = readFileSync('public' + path);
    const decoded = await asset(path, type, [map, ...snapshots].includes(path) ? 'gzip' : undefined);
    assert(decoded.equals(source), 'Source mismatch: ' + path);
    if (type === 'application/json') JSON.parse(decoded);
    if (path === '/planet_data.json' || path === '/gateways.json') assert((await asset(path, type, 'zstd')).equals(source), path);
  }

  const notice = manifest.files['main.js'] + '.LICENSE.txt';
  assert((await asset('/LICENSE.txt', 'text/plain')).equals(readFileSync('LICENSE')));
  await asset(notice, 'text/plain');
  const expected = ['/index.html', '/robots.txt', '/manifest.json', '/asset-manifest.json',
    '/LICENSE.txt', notice, ...icons, ...bundles, ...snapshots, shield, map, ...design];
  assert.deepEqual(tree.sort(), expected.sort(), 'Unexpected /srv contents');
  for (const path of ['/gdds/missing.css', '/gdds/assets/missing.woff', '/missing.json', '/missing.svg', '/parse_svg.py', '/update_population.py',
    '/.env', '/package.json', '/src/App.js', '/total_plots_cache.json', manifest.files['main.js'] + '.map']) {
    const { status, body } = await request(port, path);
    assert.equal(status, 404, path);
    assert(!body.toString().includes('<title>The Grand Ducal Atlas</title>'), path);
  }
}

docker('run', '--rm', image, 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile');
for (const port of [8080, 9173]) {
  const env = port === 8080 ? [] : ['-e', 'PORT=' + port];
  const id = docker('run', '--rm', '-d', '-p', '127.0.0.1::' + port, ...env, image);
  try {
    const local = Number(docker('port', id, port + '/tcp').split(':').pop());
    for (let i = 0; i < 50; i++) {
      try {
        const response = await request(local, '/', { host: 'preview.example' });
        assert.equal(response.status, 200);
        break;
      } catch (error) {
        if (i === 49 || !['ECONNREFUSED', 'ECONNRESET'].includes(error.code)) throw error;
        await delay(100);
      }
    }
    const files = docker('exec', id, 'find', '/srv', '-type', 'f').split('\n').map(file => file.slice(4));
    await verify(local, files);
    console.log('Passed on container port', port, 'with', files.length, 'served files');
  } finally {
    docker('rm', '-f', id);
  }
}
