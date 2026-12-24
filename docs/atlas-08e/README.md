# Atlas 08E operator guide

The Atlas is usable as one static service. The worker is optional. Merging code alone does not turn on the scheduler or proxy. No FNAR token, external database, shared web volume, cron service or new public hostname is required.

## Railway configuration after owner approval

Use two services in the **same project and environment**. Use the same reviewed commit of `Mcfluffles/gdarc-atlas` (branch `main`) for both. Set the root directory to the repository root. Use Dockerfile builds, with no custom build, start, pre-deploy or cron commands. Do not attach a public domain or TCP proxy to the worker. Leave the existing Atlas domain and College allowlist alone.

| Setting | Existing Atlas web | New service named atlas-snapshots |
| --- | --- | --- |
| Dockerfile | `Dockerfile` | `Dockerfile.snapshots` |
| Process from image | Caddy with /etc/caddy/Caddyfile | `node worker/server.mjs serve` in /app |
| Port | Railway-injected PORT, local default 8080 | Set PORT=9090, binds :: for private IPv6 and IPv4 |
| Health check | GET / | GET /health, allow 120 seconds for startup validation |
| Volume | None | Attach one persistent Railway volume at /data, start with 1 GiB, enable backups |
| Replicas | Existing setting | Exactly one, always running, disable serverless sleep |
| Resources | Existing setting | Start with 1 vCPU and 3 GiB RAM, restart on failure |
| Networking | Existing HTTPS entry point | Private DNS atlas-snapshots.railway.internal only |

Set the following service variables individually. Keep worker configuration out of shared variables.

| Service | Variable | Value and default |
| --- | --- | --- |
| Worker | RAILWAY_DOCKERFILE_PATH | `Dockerfile.snapshots` to override root Dockerfile discovery |
| Worker | PORT | `9090` (also the image default) |
| Worker | SNAPSHOT_DIR | `/data` (default). The volume must cover this entire writable directory, including SQLite sidecars. |
| Worker | SNAPSHOT_ENABLED | `false` or unset initially. Only literal `true` starts the periodic scheduler. |
| Web | SNAPSHOT_UPSTREAM | Unset by default. Set to `atlas-snapshots.railway.internal:9090` only after verifying the worker. No scheme, path, credentials or trailing slash. |
| Web | NO_PROXY | Only if using an outbound HTTP proxy, append the exact private worker hostname to the existing exclusions. |

The worker makes anonymous outbound HTTPS requests to api.fnar.net. Caddy uses private HTTP and only forwards GET/HEAD for the manifest and lowercase 64-hex JSON digests. It strips cookies and Authorization. Dial, response-header and read timeouts are 2, 5 and 10 seconds. The private health route and administrative commands are never forwarded. Neither service needs access to a Git credential at runtime.

## Activation checklist

1. Verify the static release first with SNAPSHOT_UPSTREAM unset. Check /, /gateways.json, map selection, both Gateway planning strategies and a route. Data status should show bundled data. No snapshot manifest requests should appear.
2. Start the private worker with its volume attached and automation off. In a **Railway SSH shell inside that service**, run the following from /app. A local CLI with injected variables does not mount the volume.

```sh
node -v
df -h /data
node worker/server.mjs status
node worker/server.mjs dry-run gateways
node worker/server.mjs dry-run planets
node worker/server.mjs dry-run population
```

3. Inspect the outcome, held row counts, rename and out-of-scope counts, duration and peak KiB. These dry runs contact FNAR, validate and discard candidates. They can initialize an empty store. Avoid repeated requests within an upstream cache or Retry-After window. Do not enable automation on unexplained rejection. Use the 08A manual comparison to investigate excluded changes.
4. Seed with the following commands, one at a time. Each successful command publishes one layer privately. A skipped or failed run exits nonzero. Inspect status before retrying. The literal layer names are gateways, planets and population. Omitting the name runs all three sequentially.

```sh
node worker/server.mjs refresh gateways
node worker/server.mjs refresh planets
node worker/server.mjs refresh population
node worker/server.mjs status
node -e "fetch('http://localhost:9090/atlas-snapshots/manifest.json').then(r=>r.json()).then(console.log)"
```

5. Verify all three non-null references, retrieved times, attempt outcomes and retained generation IDs. Then set the web upstream and roll out that configuration. The proxy is enabled at runtime. Check from the existing HTTPS origin.

```sh
curl -fsSI https://atlas.gdarc.space/gateways.json
curl -fsS https://atlas.gdarc.space/atlas-snapshots/manifest.json
curl -I https://atlas.gdarc.space/atlas-snapshots/status
```

   Expect X-Atlas-Snapshots 1, a schema 1 manifest and 404 respectively. Fetch a referenced /atlas-snapshots/DIGEST.json and compare the decoded SHA-256 with the digest. Confirm the manifest is no-store and the digest response is immutable. Check all three rows under **Data status**. Verify the selected route against the evidence in the installations inspector. Do not assume the fixture's activation happened upstream.
6. Set SNAPSHOT_ENABLED=true on the worker. Confirm the same generation survives restart and paused is false. Verify advances in attempts.gateways.success after its next due time and both daily successes after their due times. A successful unchanged check can leave generation and digests unchanged. Check Railway memory, logs, volume use and error rates over at least two cycles. Confirm an open tab rechecks on resume.

## Publication and failure policy

- Node 24 uses the built-in SQLite driver. Files are immutable JSON byte sequences stored as content-addressed BLOBs in a compatibility-specific SQLite file. No raw feed is stored. A single BEGIN IMMEDIATE writer stages a complete candidate, reads it back, validates its digest and joins, then commits the new references, retention and control record together in WAL mode with FULL synchronization. Competing triggers skip. Readers see committed transactions. A failed write or interrupted transaction rolls back on recovery. There are no loose staging files.
- A minute timer starts one child process for the oldest due layer. Fresh stores stagger first due times by 0, 10 and 30 minutes. Scheduled jobs have at least five minutes between completion and the next start. Due times use UTC milliseconds from completion, hourly for /gateway and every 24 hours for each bulk planet query. The child exits after the job to release memory. A restart processes overdue work once per layer. Pausing stops new jobs and persists across restarts. A writer already running may cause an operator command to return busy. Retry after completion.
- The importer enforces HTTPS, JSON, no redirects, a 120-second deadline per attempt and 16/96/160 MiB decoded limits respectively. At most three attempts use bounded waits with up to 500 ms jitter. Long Retry-After, max-age and Expires holds survive scheduled and manual refreshes. A rejected layer keeps its prior reference. No polling of individual planets. The existing interactive corporation lookup is separate from snapshots.
- Gateway installation IDs, codes and locations must survive. A missing installation blocks the layer. Operational changes and explicit reciprocal unlinking are valid. Only consistent reciprocal evidence can create a pair. Incoming evidence must be supplied, including an empty array for unlinked sites. Fuel telemetry, personnel and contractor fields stay out. Routing still requires both ends operational.
- Both daily feeds must match all bundled planet IDs and codes. Only observations, current fields, intervals and five facility flags can overlay planet data. Workforce uses the 08B newest-report calculation. Missing and older reports retain previous values, including real zeros. Conflicting equal-time workforce observations reject the candidate. No new names or aliases are applied. Review counters cover name differences and selected environment/resource count differences. Use the full manual importer for detailed diffs.
- Coverage must remain at least 95% of prior report coverage and of the larger baseline/prior count for each enabled facility flag and planets with program history. More than 5% held rows across the planet set also blocks publication. No Gateway count-loss tolerance. The newest observation and HTTP source age must be within six hours for Gateways or 72 hours for daily layers. Future observations fail. Scheduled future COGC intervals are legitimate.
- Packaged data loads first. While visible, tabs check on load, resume and every 15 minutes. HTTPS or localhost is needed for Web Crypto. A 30-second deadline bounds a check. Only changed digests are downloaded. Incompatible, stale (over five minutes of manifest clock skew), invalid or incomplete candidates leave the prior coherent in-memory set intact. Cold starts use the worker's startup-verified head or bundled files. Gateways become stale after two hours and daily layers after 48 hours since successful retrieval. Observation dates remain independent. A 30-day warning on a used installation or workforce observation is separate from the service clock.
- Layer references include oldest/newest observation times, fetched and validated times. Published dates the generation. A byte-identical result updates the job success time without rewriting content or pretending the observation changed. All generations younger than one hour plus at least the latest three are kept. After the grace period an old uncached digest can return 404. The next poll can pick up a newer manifest.

## Recovery and disable

```sh
node worker/server.mjs status
node worker/server.mjs pause
node worker/server.mjs rollback GENERATION_ID
node worker/server.mjs status
# Only after investigation
node worker/server.mjs dry-run gateways
node worker/server.mjs resume
```

Use a retained numeric ID from status. Rollback verifies the target, creates a new generation pointing at its exact compatible content and atomically pauses promotion. Resume allows due jobs on the next tick if enabled. Manual refresh also respects pause. Explicit `node worker/server.mjs reset` publishes all-bundled references and pauses. It does not edit packaged files. Use reset only when deliberately abandoning the current observation floor.

For immediate static operation, remove SNAPSHOT_UPSTREAM on the web service and restart it. Reload open tabs to drop their in-memory data. Set SNAPSHOT_ENABLED=false and restart the worker to stop its timer. Pausing alone keeps serving the previous data. For code rollback, revert the merge with `git revert -m 1 MERGE_SHA` or revert the squash commit and rebuild. No bundled data migration is needed.

The compatibility key covers schema, ordered system/planet identities, Gateway identities and baseline observation stamps. Update both services together for a new baseline. A mismatch keeps the browser on the last good set or packaged data. A different key creates a separate database. Budget space for old keys and archive them offline after the rollback period. If the volume is empty, bootstrap from the packaged baseline and repeat the seed checks. A damaged layer at startup falls back to a verified retained generation or bundled data and pauses. For unreadable SQLite files or a full disk, disable the proxy, stop the worker, preserve the whole volume, restore a consistent backup or attach a new empty volume and repeat activation. Never copy just the main file from an active WAL database.

## Resource measurements

The local Node 24.22.3 synthetic workforce benchmark processed 83,152,864 decoded bytes in 6.916 seconds including baseline and storage startup. Peak job RSS was 714,076 KiB (697 MiB). The historical 08C inspection listed 83,153,514 bytes. The local idle listener measured 124,188 KiB RSS. These are separate processes. The fixture uses generated report histories and includes memory for a mock response. Real payload shape, network and Railway limits can differ. Recheck with a private dry run before enabling. Provisioning guidance allows headroom for the 160 MiB response ceiling and JSON parsing. Monitor rather than assuming the byte cap bounds heap usage.

In the local demonstration the three decoded payloads were about 40 KB, 2.38 MB and 428 KB. SQLite also needs WAL, index and grace-period space. The populated test volume was about 4.4 MB during repeated Gateway changes. Check free space before a reset or version change.

## Reproducible local demonstration

Use Node 24 and Docker on Linux with a fresh local directory. Run from the repository root in one shell. Package installation and base image pulls may require network access. All FNAR responses in the demonstration come from synthetic fixtures. Never mount a real volume into this exercise. Keep the host clock accurate and later than the bundled observation dates.

```sh
npm ci
npm run atlas:test
CI=true npm test -- --watchAll=false --runInBand
node --test tests/snapshots/*.test.mjs
node tests/snapshots/measure.mjs
npm run build
docker build -t atlas-web:08e .
docker build -f Dockerfile.snapshots -t atlas-worker:08e .
node scripts/smoke-image.mjs atlas-web:08e

export DEMO_DIR="$(mktemp -d)"
node tests/snapshots/demo.mjs unlink
node tests/snapshots/demo.mjs planets
node tests/snapshots/demo.mjs population
docker network create atlas-demo
docker run -d --network atlas-demo --name atlas-demo-worker \
  -v "$DEMO_DIR:/data" -e SNAPSHOT_ENABLED=false atlas-worker:08e
docker run -d --network atlas-demo --name atlas-demo-web \
  -p 127.0.0.1:5093:8080 -e SNAPSHOT_UPSTREAM=atlas-demo-worker:9090 \
  -e NO_PROXY=atlas-demo-worker atlas-web:08e
docker run -d --name atlas-demo-static -p 127.0.0.1:5092:8080 atlas-web:08e
node tests/snapshots/proxy.mjs 5092 disabled
node tests/snapshots/proxy.mjs 5093 enabled
```

Open http://localhost:5093 and expand Data status. Enable Gateway network, Advanced Options → Pathfinding and Compare Gateway routes. Choose UV-351 and HM-301 with ship volume blank. Expect six jumps either way. Run each command below separately. After each, switch tabs and return to trigger a check. Keep the same map and endpoints.

```sh
node tests/snapshots/demo.mjs active
node tests/snapshots/demo.mjs upkeep
node tests/snapshots/demo.mjs unlink
node tests/snapshots/demo.mjs broken
node tests/snapshots/demo.mjs active
```

| Synthetic event | Pairs | Expected result |
| --- | ---: | --- |
| Initial unlink | 19 | Six ordinary jumps |
| Activation | 20 | GTW-ZIM-253 at UV-351a → GTW-CJE-088 at HM-301b, one crossing saves five |
| Upkeep failure | 20 | Warning pair remains visible, six jumps |
| Reciprocal unlink | 19 | Arc removed, six jumps |
| Broken incoming evidence | 19 | Rejected, unchanged generation, last good |
| Restoration | 20 | One crossing again |

Check UV-351 to KW-688 still uses GTW-JIH-286 → GTW-NUY-463 and saves three jumps. In this exercise the CLI injects synthetic HTTP responses into the production ingestion and publication path. The timer stays off. The Node tests drive the same due decisions with a fake clock. The browser receives only the served manifest and immutable files.

```sh
docker stop atlas-demo-worker
node tests/snapshots/proxy.mjs 5093 unavailable
# Open a new tab now to check the packaged fallback.
docker start atlas-demo-worker
# Wait until /health is ready, then return to the tab.
node tests/snapshots/proxy.mjs 5093 enabled
docker exec atlas-demo-worker node worker/server.mjs status
```

Exercise rollback with a retained ID in the local worker. Check the paused status after restart. Stop and remove only the three demo containers and their network when finished. The isolated DEMO_DIR remains on the host for inspection.

```sh
docker rm -f atlas-demo-worker atlas-demo-web atlas-demo-static
docker network rm atlas-demo
```

## Evidence review at 2026-12-24 04:48:56 UTC

The bundled 4,576 planets reproduce the earlier 451 named windows with a null current type and a minimum-date end. At Gallus (AM-783b) the chamber exists. The construction window starts at 2026-12-18T22:08:37.842Z inclusive and ends at 2026-12-25T22:08:37.842Z exclusive. Its current operation is unconfirmed. These are historical counts. The display moves with UTC time.

| Classification | Before | After |
| --- | ---: | ---: |
| Generic type mismatch | 455 | 0 |
| From schedule | 0 | 451 |
| Explicit inactivity against schedule | 0 | 3 |
| Partial evidence, missing type | 0 | 1 |
| End mismatch | 8 | 8 |
| Confirmed | 79 | 79 |
| Inactive | 63 | 63 |
| Expired | 172 | 172 |
| Unknown | 3,799 | 3,799 |

The named-program filter defaults to confirmed evidence. **Include schedule-only programs** applies to search and overlay together. Dashed rings indicate schedule-only systems. A solid match takes priority when a system has both. All Programs still selects chambers. No Program requires an inactive interval with corroboration. No historical reports were regenerated.

### Local Chromium screenshots

The COGC examples use bundled historical evidence. Status and Gateway examples use the local synthetic service. They do not represent live activation.

| View | Desktop 1440 × 900 | Phone 390 × 844 |
| --- | --- | --- |
| Gallus | [Schedule](gallus-1440.webp) | [Schedule](gallus-390.webp) |
| Explicit conflict | [Inactive report](conflict-1440.webp) | [Inactive report](conflict-390.webp) |
| Data status | [Layers](status-1440.webp) | [Layers](status-390.webp) |
| Synthetic activation | [Map](activation-1440.webp) | [Map](activation-390.webp) |
| Synthetic itinerary | [Steps](itinerary-1440.webp) | [Steps](itinerary-390.webp) |
