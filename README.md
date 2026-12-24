# The Grand Ducal Atlas

This [Grand Duchy of Arclight](https://gdarc.space/) fork of
[Taiyi-94’s Prosperous Universe Map](https://github.com/Taiyi-94/prun_universe_map)
adds a political layer to the Prosperous Universe game map. The original map
is copyright © 2024 Taiyi-94 and distributed under the [MIT License](LICENSE).

## Chamber programs and upkeep (08F)

Choose **COGC programs** or **COGC upkeep** under Chamber map. Use **Filter**
to apply the selected program to search, then combine it with upkeep conditions
and other planet filters. Expand **Upkeep** on a planet for quantities and UTC
evidence. See [08F behavior, compatibility checks and rollout](docs/atlas-08f/).

## Optional automatic snapshots (08E)

The web image starts with packaged data. **Data status** shows retrieval
times, layer sources and the last refresh outcome. With an optional private
worker, validated Gateways can refresh hourly and program, facility and
workforce observations daily. The browser checks on load, resume and every
15 minutes while visible. On failure it retains the last verified set or
the packaged data. The worker and proxy are off by default.

See the [Railway runbook, offline demonstration, COGC findings and screenshots](docs/atlas-08e/).
Run `node --test tests/snapshots/*.test.mjs` in addition to the checks below.

## Run and check locally

Use Node 24 and npm 11 (tested with 24.22.3 and 11.19.1).

```sh
npm ci
npm start
```

Open http://localhost:3000. Choose a star or use **System details** to select
by code. Use **Full universe** and **Fit Arclight** to change the view.
**Arclight territories** toggles all political graphics while preserving the
selected system's affiliation in the sidebar. Expand **Legend** to toggle
**Borders**, **Shading** and **Labels** independently. Turn all three off for
rings alone. The shield in the masthead stays visible.
The gold line traces the Grand Duchy, thin solid lines separate duchies and
fine dashes separate their sectors. The dashed lines hide at full-universe
zoom. Gateway mode temporarily hides all political graphics and restores
your settings when you return.

On small screens open **Map tools** for search and filters. **Advanced Options**
includes pathfinding, data overlays and gateway planning.

```sh
CI=true npm test -- --watchAll=false --runInBand
npm run build
npm run serve
```

The test command includes offline territory validation. The last command
serves the production build at http://localhost:5000.

## Grand Ducal Design System

The local [GDDS v1 stylesheet](public/gdds/gdds-v1.css) carries the portable
foundations from `Mcfluffles/gdarc` root `style.css` at
`068ed63a41856fbe6864f26a5adf439013ea8210`. Update it together with the
three relative WOFF files and both OFL notices under `public/gdds/assets/`.
Keep Atlas overrides in `src/` and check any file list changes against
`.dockerignore` and `scripts/smoke-image.mjs`. The existing Arclight
escutcheon is a separate heraldry asset. The Atlas has no portal runtime
dependency.

The open gold arc marks the selected system. The legend reports when
sector lines are hidden by zoom and when captions lack room. On narrow
screens use the edge tab for system details or Gateway results. Escape
dismisses the active panel. [Desktop and phone captures](docs/gdds-05/)
use the offline College fixture.

## Compare Gateway routes (08D)

Open **Advanced Options → Pathfinding**. Pick two stars or use the system
picker. The default still minimizes the sum of ordinary lane distances.
Turn on **Compare Gateway routes** before or after picking the endpoints.
The Origin and Destination lists also work with a keyboard. Turn comparison
off to restore the distance route between the current endpoints.

- **Conventional** minimizes ordinary jumps. **Gateways allowed** minimizes
  total jumps and breaks ties with fewer crossings. Each lane and each crossing
  costs one jump. Transfers within a system add no jumps.
- Savings compare those two minima. A tie shows one ordinary itinerary.
  If only the assisted route exists, savings are undefined. Conventional
  travel remains available while the network loads or if it fails.
- Select a result to read the steps and highlight it. Follow gold ordinary
  lanes and teal arrows for crossings. Check the exact boarding and arrival
  codes, especially when changing facilities within a system. The selected
  crossings stay visible independently of the network controls.
- **Show route on map** fits the trip. On a phone, reopen **Itinerary** for
  the steps. **Reverse trip** recalculates in the other direction.
  **Clear route** removes both endpoints.

The comparison uses the same reviewed FNAR snapshot and resolver as the
inspector. Only confirmed reciprocal pairs between distinct graph systems
with two operational installations and no unresolved issues are eligible.
The inspector still shows impaired connections. An observation older than
30 days is marked stale and remains eligible if the evidence supports it.
Verify availability in game. Access, remaining daily slots, fares, time and
fuel use cannot be inferred from this comparison.

Leave **Ship volume** blank to skip fit checks. A positive finite volume in
m³ applies a conservative filter. Both ends must report valid positive limits
at least as large as the ship. The itinerary shows the lower limit.

**Gateway Mode** is separate. Single Origin and Dual Origin still use
ordinary FTL distances for hypothetical construction. They hide comparison
marks during planning. Planned sites never enter the routing graph.

See the [08D examples and screenshots](docs/atlas-08d/).

## Gateway network and reviewed releases (08C)

Turn on **Gateway network** in the ordinary map. **Connections** toggles
the network arcs independently of a highlighted itinerary. Open **Network key** for the snapshot date and counts. Tap a gold
ring or open **Installations** and search by installation, planet or system.
Choose an installation at that host, inspect the reported partner, or fit
the pair on the map. Escape returns to the list, then to system details.
On phones the map action closes the drawer. Reopen it with the edge tab.
**Advanced Options → Gateway Mode** temporarily hides this layer for Single
Origin and Dual Origin planning. Clearing a plan leaves the snapshot intact.

The [08C record and screenshots](docs/atlas-08c/) document the reviewed
release. One row in public/gateways.json represents one GatewayId.
LocationNaturalId resolves exactly to a planet or system. Names are labels.
An arc needs distinct installations with ESTABLISHED status in both directions,
mutual outgoing IDs and consistent supplied incoming lists. Null or omitted
incoming evidence supplies no corroboration. An explicit empty list contradicts
a reported incoming link. Incoming evidence alone never creates a connection.
Same-system pairs remain in details. Parallel pairs receive separate bends.
Unlinked, uncertain and established describe evidence. Operating condition,
construction, upkeep and nominal limits do not guarantee availability.
Timestamp dates each observation. RetrievedAt dates the anonymous response.
Established, LinkEstablished and UpgradeCreated are separate source events.
A connection appears only after a reviewed refresh, build and release.

### Refresh only the Gateway layer

1. Start a clean review branch from main using Node 24 and npm 11. Use fresh
   output directories. The 08A inspection requests all sources including
   the anonymous base GET https://api.fnar.net/gateway. No token is needed.

```sh
npm ci
npm run atlas:inspect -- --live --out .atlas-review/pre08c
sha256sum .atlas-review/pre08c/{manifest,comparison,gateways}.json
```

2. Review the manifest, report, Gateway candidate and comparison against
   the current baseline. Check retrieval success, count, observation dates,
   exact added/changed/missing IDs, co-locations, reciprocal evidence and
   warnings. Stop on losses or broken identities. Keep the inspection
   read-only. For a new review record the manifestHash and comparisonHash
   in docs/atlas-08c/provenance.json before staging. Preserve the previous
   record in Git. Never use a sample or change an inspection status.

```sh
npm run atlas:gateways -- --from .atlas-review/pre08c --out .atlas-review/ready08c
```

3. Inspect plan.json and the sanitized staged gateways.json. Check the field
   diff, counts, anomalies and public projection. The projection excludes
   contractor, fee, jump and fuel telemetry. Copy the run metadata, candidate
   hash, before/after counts and file hashes from the plan into the review
   record. Preserve original08BHash across future reviews. Use the exact printed plan digest after review only.

```sh
npm run atlas:gateways -- --from .atlas-review/pre08c --out .atlas-review/ready08c --apply REVIEWED_PLAN_SHA256
npm run atlas:test
CI=true npm test -- --watchAll=false --runInBand
npm run build
docker build -t gdarc-atlas:local .
node scripts/smoke-image.mjs gdarc-atlas:local
git diff --check
```

4. The command recomputes the plan, checks baseline revision and files,
   re-reads staged bytes through the baseline reader, saves previous.json
   in the stage and atomically renames one verified file on the same filesystem.
   Keep inspection runs and staging files outside Git and the build. Review
   the Gateway diff independently and submit the data and provenance for review.
   The 08B command still writes only its original four files.
5. An exact replay needs the retained frozen inspection and a clean checkout
   at ab67da96cedc06312f14c1cdddac39a181aed357 with the 08C tooling and
   provenance changes applied without committing. Use a new staging directory.
   Later retrievals require new evidence. To roll back just this release on
   a recovery branch, restore the previous file, review the older snapshot's
   legacy metadata before release, update the active digest and repeat checks.

```sh
git restore --source=ab67da96cedc06312f14c1cdddac39a181aed357 -- public/gateways.json
```

## Reviewed refresh (08B)

The [review record](docs/atlas-08b/provenance.json) identifies the frozen live
inspection and four output hashes. Bundled files remain the fallback.
The comparison still reports historical second-newest disagreements for audit.
No reader uses that rule. The shared resolver evaluates half-open UTC intervals
at the current time. A unique named period is searchable by default. Missing
summaries can coexist with a selected program. Inactivity, conflicts and
unresolved short overdue bills exclude a named match. No Program selects an
eligible empty interval. All Programs tests chamber presence. The shared
clock re-evaluates deadlines, selections and retained reports on resume
and at their boundaries.

Names resolve by natural code, current name, then Aliases. Political designations
are separate. NameObservedAt dates changed names, FacilitiesObservedAt dates
verified facility flags and COGCObservedAt records the general planet timestamp.
The legacy Timestamp and COGCProgramStatus remain historical. Resource
concentrations, environment at legacy precision, requirements in original order,
connections, sectors and stellar measurements are preserved. Removed legacy
submission identities, naming metadata and votes are excluded from imports.
Workforce uses one observation per code. Open the people icon with Enter and
dismiss with Escape. Reports older than 30 days are marked Stale. Missing
observations are unknown. A zero is a measured value.

### Operator procedure

1. Use a clean feature checkout on the reviewed pre-refresh revision, Node 24
   and npm 11. Run the 08A live inspection above into a new directory and read
   report.md, manifest.json, comparison.json and the candidates. Confirm source
   completeness, name joins, ordinary edges, held fields, tier parity, program
   conflicts, workforce exceptions and protected file hashes. Never commit
   the run directory.
2. Each review binds the manifest and comparison digests in prepare.mjs.
   A new live retrieval has different evidence and requires a new code review
   of those pins and field decisions. No CLI option can override the holds.
   For an exact 08B replay, use the retained frozen run in a separate checkout
   at ad943c71ba37d0db2c117d59cdcb46dd67f09265 with the 08B tooling commit
   applied using git cherry-pick --no-commit. The ignored evidence must be
   available locally. A fresh clone can verify the output hashes independently
   but cannot recreate historical API responses.
3. Stage in a new direct child of .atlas-review. Inspect plan.json and the four
   staged files. Repeat with the printed SHA-256 only after review.

```sh
npm run atlas:prepare -- --from .atlas-review/fresh08b --out .atlas-review/ready08b
npm run atlas:prepare -- --from .atlas-review/fresh08b --out .atlas-review/ready08b --apply REVIEWED_PLAN_SHA256
```

4. Apply recomputes the plan, validates the staged bytes and baseline, then
   replaces only the four fixed files. Each rename is atomic. A caught failure
   restores prior writes. After an interruption inspect originals/ in the stage
   and restore all four from Git before retrying in a new directory. Re-run
   atlas:test, the React suite, production build, diff checks and smoke tests.
   Commit snapshots separately. The command never commits or deploys.

### Holds and rollback

Eight inclusive site counts exceed capacity. Leave Available and both plot
files untouched. 08B held the 34 bundled Gateways for the separate 08C review above. Keep all 894 ordinary pairs.
Changes to the bundled files still require manual review.

For data-only rollback on a clean recovery branch, restore exactly the reviewed
files and commit the result. For a complete rollback revert the PR merge commit
with git revert -m 1 MERGE_SHA, or revert the squash commit normally. Review
subsequent changes first and rerun checks before release. The pre-refresh
snapshots contain legacy submission and vote metadata. Review public exposure
before republishing them. The 08B facility regression expects refreshed data.

```sh
git restore --source=ad943c71ba37d0db2c117d59cdcb46dd67f09265 -- public/prun_universe_data.json public/systemstars.json public/planet_data.json public/population_data.json
```

## Inspect FNAR v1 data manually (08A)

From the Git checkout, use Node 24.22.3 and npm 11. The importer uses Node built-ins.
It has no publication step, scheduler or web application dependency. Start with
the small synthetic input and matching baseline under `tests/atlas-data/`.

```sh
npm ci
npm run atlas:test
npm run atlas:inspect -- --fixture tests/atlas-data/sample.json --as-of 2026-12-24T04:25:00Z --out .atlas-review/sample
```

Read `.atlas-review/sample/report.md` first. The examples mix invented identifiers
and measurements with historical test cases. Fixture mode does no fetching. To
inspect the separate, reduced investigation sample, use the following command
with the kit extracted in the current directory or change the fixture path.

```sh
npm run atlas:inspect -- --fixture reference/fnar-sample.json --repository-slice --as-of 2026-12-24T04:25:00Z --out .atlas-review/reduced
```

This fixture-only flag compares against matching bundled IDs and the graph induced
by the included systems. It suppresses removals outside the slice. Missing build
materials can prevent carry-forward on this deliberately narrow input. Neither
fixture is evidence of global coverage.

For a full comparison with the read-only working-tree snapshots, run

```sh
npm run atlas:inspect -- --live --out .atlas-review/live
```

Use a clean checkout. The manifest records HEAD and hashes the actual files read.
Live mode makes anonymous GETs to [FNAR v1](https://api.fnar.net/swagger/v1/swagger.json)
using the fixed [endpoint list](scripts/atlas-data/source.mjs). No cookies, tokens,
company lookup, per-planet requests or redirects. Each successful response is
read once, in sequence. The planet and population queries run separately.
Decoded limits are 96 MiB for planets, 160 MiB for population and 16 MiB each
otherwise. Allow enough heap for parsed JSON as well as the byte buffers. The
120-second timeout applies per attempt. Network failures and HTTP 408, 429, 500,
502, 503 and 504 get at most two retries. A Retry-After longer than 30 seconds
stops the run. No response bodies are archived.

### How to review a run

Use a **new** direct child of `.atlas-review/` each time. Start the name with an
ASCII letter or digit and use only letters, digits, hyphens and underscores
(maximum 80 characters). Absolute paths, traversal, symlinks and existing runs
are rejected. Only after validation does the importer write a temporary directory
and rename it into place. A failed write removes the pending directory. To
clean up, delete only your chosen run directory, for example
`.atlas-review/sample/`. After an interrupted process, remove its orphaned
`.pending-*` directory only after confirming the process has stopped.

- Exit 0 means inspection finished. **No status permits promotion.**
  `ready-for-review` means the checks found no blocking incompatibility.
  `needs-investigation` records unresolved decisions per layer.
- Invalid runs exit nonzero with an error on stderr and no finalized output.
  Examples include malformed responses, corrupt baseline joins, duplicate IDs,
  invalid dates, future workforce reports, unresolved endpoints and missing
  assigned systems. Losing more than 10% of baseline IDs in any compared layer
  fails even when additions mask the loss. Smaller removals are held for review.
  A live run also fails above 10% unknown inclusive counts.
- `manifest.json` records fixture provenance or retrieval times, row counts,
  SHA-256 digests, comparison time, keys and blockers. `--as-of` takes an ISO
  timestamp with a time zone and defaults to run start. It evaluates age and
  programs, not a historical API query. Observation buckets distinguish future,
  up to 7 days, over 7 through 30 days, older and undated values.
- `comparison.json` holds IDs, old/new changes, field coverage and full exception
  lists. Markdown limits lists to ten examples. Measurement differences that
  round to the same IEEE binary32 value as the legacy coordinates, stellar
  values, environment or deposit factors are recorded separately. Candidates
  keep source precision. Precision-only rows take precedence over timestamp-only
  rows. Added fields without a legacy equivalent are reviewed separately.
- The eight sorted JSON arrays are review projections, **not drop-in public
  files**. Retrieval metadata lives outside them. Missing fields, explicit
  nulls, zero and false have different meanings. Raw histories of workforce
  reports, COGC votes, personnel and contractor details are excluded.

### Layer mappings and holds for 08B

| File | Key and interpretation |
| --- | --- |
| systems.json | SystemId, NaturalId, sector, name, type and coordinates. Connections become ConnectingId objects. Compare directed references and unordered ordinary endpoints against graph_data.json. Asymmetry or topology drift blocks review of the affected layers. Preserve the existing SVG, weights, political assignments and prior names for alias review. |
| stars.json | Join by SystemId and verify natural code and sector. Read stellar mass and luminosity from stars and map systems.MeteroidDensity to MeteoroidDensity. |
| categories.json and materials.json | Resolve MaterialCategoryId to CategoryId and CategoryName. Compare ores, gases, liquids and minerals used by search. |
| planets.json | Reverse PlanetIds to exactly one SystemId per PlanetId. NaturalId and Name become PlanetNaturalId and PlanetName. Compare gravity, pressure, temperature, surface, fertility and all five facility flags. Resource Type and Concentration become ResourceType and Factor with no percentage or phase scaling. |
| population.json | Key by planet code after the PlanetId join. Retain the greatest ReportTimestamp, epoch milliseconds, simulation period, grace flag and five workforce tiers. A missing report produces no population row. A regression retains the newer verified baseline with provenance. |
| sites.json | PlanetId, total Plots and inclusive Count. Compare to total_plots_cache.json and list the old plots_data.json availability separately. Missing counts stay unknown. Count above capacity is an exception. Do not infer free plots or change Available without game validation. |
| gateways.json | GatewayId identifies an installation. Resolve LocationNaturalId as an exact planet or system. Preserve co-located and unlinked facilities, construction, upkeep, technical limits and upgrade status. Only OutgoingLink names a directed target. Check incoming references and status. Deduplicate pairs by installation IDs only in summaries. |

Missing BuildRequirements can use only the same verified planet, parent, code
and matching material IDs and tickers. RequirementsSource documents each decision.
Without a match, leave the tier unavailable. Never substitute an empty list.
COGC Type, StartTime and EndTime map to ProgramType, StartEpochMs and EndEpochMs.
Keep the reported current field, complete intervals and active intervals
(start inclusive, end exclusive) separate. The minimum-date sentinel means no
stated end. The 08A report compares the historical second-newest rule on both
histories for diagnostics. See [08F](docs/atlas-08f/) for the current resolver.

Workforce follows `public/update_population.py`. For each tier, floor the
nonnegative previous population times the unemployment rate, then add the
population difference and subtract reported open jobs. Positive balance is
unemployment, negative balance is unmet jobs. Population uses NextPopulation.
Keep source report time distinct from retrieval time. A latest report older
than 30 days warrants review. The Gateway inspector retains installations without
OutgoingLink. An established link alone cannot establish operational readiness,
and installation names never create graph edges.

## Production image

From the repository root with Docker and Node 24, run the HTTP checks with

```sh
docker build -t gdarc-atlas:local .
node scripts/smoke-image.mjs gdarc-atlas:local
```

The script validates Caddy, starts disposable loopback containers on random
host ports, and checks both default and injected container ports. It checks
the served file list, page bundles, MIME types, cache policy, missing paths,
and gzip and zstd against the original planet data. It removes its containers
and keeps the image for browser checks.

For a local browser run `docker run --rm -p 127.0.0.1:5000:8080 gdarc-atlas:local`
instead of `npm run serve`. Stop with Ctrl+C. Use the [offline College
checks](#offline-verification) and the search examples below at desktop and
phone widths. Check initial fit, Void and claim visibility, zoom, the return
link, Clear, Pathfinding and Gateway mode.

The Node 24 builder uses the lockfile. Keep the public file list in
`.dockerignore` and the smoke check in sync when adding runtime assets.
Caddy serves the built files over HTTP on `PORT` (default 8080). Hashed bundles and digest-addressed releases receive immutable caching.
Rebuild to change packaged files. See 08E for runtime releases.

### Railway release after merge

1. Add **Atlas** beside Portal and Heralds in the existing production environment.
   Connect `Mcfluffles/gdarc-atlas`, branch `main`, repository root. Use the
   Dockerfile and default command. Leave build, start and pre-deploy overrides
   empty. Set the health check to `/`. Railway terminates TLS. No shared
   secrets, databases, volumes or jobs are needed.
2. Confirm the deployed SHA matches the merge and test the generated HTTPS
   domain, assets, search and controls. Keep the College allowlist limited to
   `https://atlas.gdarc.space`. The generated domain cannot verify this integration.
3. Add only `atlas.gdarc.space` to Atlas. Copy the exact DNS and verification
   records Railway supplies. Preserve unrelated records. Verify DNS, certificate
   and HTTPS before linking the portal.
4. Run [Task 07 after deployment](#task-07-after-deployment) at the custom
   domain. Check the real request to
   `https://heralds.gdarc.space/api/public/atlas/v1/peerages`. If it fails,
   record the cause and verify fallback separately. A fixture cannot establish
   live success.
5. Verify both camera presets and mobile navigation over HTTPS. Record the
   live URL and tested SHA. Proceed to the portal link only after all checks
   pass. On failure restore the last good Atlas deployment if available.
   For a failed first launch leave the portal unchanged and isolate Atlas
   or remove only its newly introduced routing.

## Search by territory and facilities

Use **Advanced Options** in the existing search toolbar, under **Map tools**
on phones. **All systems** includes the Void. **Grand Duchy of Arclight**
covers all 54 resolved assignments across three duchies. **Duchy of
Arclight** covers only its 19 systems. The search uses the same membership
as the sidebar, regardless of which political graphics are visible. While
the map loads or if data is incomplete, scoped searches include only
verified members.

- Search for **HE3** and select the resource suggestion. Choose **Duchy of
  the March** and **Warehouse**. Open OF-504 to see the deposit on OF-504f.
- Press **Clear** and leave the box empty. Choose **Grand Duchy of
  Arclight** and **Shipyard**. Open AM-783 for Ementior (AM-783c) or EL-179
  for Veyra (EL-179g). The refresh also includes HM-301b and OF-185b.

Every selected facility must be present on the same planet as the deposit
or company base. Facility flags come from the selected planet snapshot and
can change. Matching cards show the snapshot date when available. The
filters add no network requests. **Clear** resets the query, territory and
facility choices and removes search highlights. Other filters retain
their settings.

## Explore the Great Peerages

Open **System details** on a phone. With no selection, choose any duchy.
With a star selected, use **All duchies** or follow **Explore duchy** from
its affiliation. For example, select SL-806 and open Devoid. Expand SL, EL
or DC to choose a resolved system and return to its planet cards. **Back**
restores focus to the previous control and leaves the map and route alone.
During pathfinding you can browse the lists, but system buttons are disabled
to avoid adding waypoints. Selecting a star on the map or in the picker
replaces the profile. Gateway mode keeps its own controls.

The Atlas owns the geography, including alternate designations. Assigned
totals come from the bundled sector lists. An incomplete join shows a
separate available count. The College of Heralds alone publishes standings,
holders, instruments and armorial links. The date refers to its collection.
Only an explicit **Vacant** indicates a vacancy.

Opening or switching duchy profiles makes one anonymous, uncached GET for all
three peerages at `https://heralds.gdarc.space/api/public/atlas/v1/peerages`.
The Atlas checks the v1 collection and public register paths before showing
any claims. It drops old results when hidden and refreshes on reopening,
page visibility, history restoration or **Retry**. A six-second timeout,
network error or invalid response shows an unavailable message with Retry.
An omitted peerage shows **No matching public entry.** Both cases offer
**Search the College**, filtered by constitutional title. Map navigation
works independently of the request.

### Offline verification

Jest mocks fetch. For browser checks, run the production server above and
use a disposable Playwright script from the repository root. Install this
route on a fresh page before navigation. The fictional fixture belongs
only in tests. Keep the production origin policy unchanged.

```js
const fixture = require('./src/__fixtures__/atlas-peerages.json');
const origin = 'http://localhost:5000';
const url = 'https://heralds.gdarc.space/api/public/atlas/v1/peerages';
let status = 200;
let json = fixture;
await page.route(url, route => route.fulfill({
  status, json,
  headers: {
    'Access-Control-Allow-Origin': origin,
    'Cache-Control': 'private, no-store, max-age=0, must-revalidate'
  }
}));
await page.goto(origin);
```

Before reopening a profile, set `json = { ...fixture, peerages: [] }` for
an empty register, or set `status = 503` and `json = { error: 'unavailable' }`.
Restore `status = 200` and `json = fixture` before pressing Retry.

### Task 07 after deployment

Mocks cannot verify live connectivity. From `https://atlas.gdarc.space`
without interception, confirm no College request at startup and one
credential-free GET on opening a profile. Check the response allows the
Atlas origin, disables caching and returns valid v1 JSON. Compare the date,
standing and links with the public register, check missing entries and
refresh after switching tabs. Block the request locally to verify search,
Retry and continued map operation, then unblock and retry.

## Map labels and heraldry

At regional fit the Atlas names Arclight, Devoid and The March. At full
universe it uses a single Grand Duchy of Arclight caption with the realm
shield where space permits. Close zoom leaves room for the native sector
initials and system names. If a caption cannot fit, the legend and system
details still identify the duchies.

[src/utils/atlasLabels.js](src/utils/atlasLabels.js) keeps candidate positions
in SVG coordinates, keyed by duchy. It checks padded text against the
corrected outer and ducal edges, the visible pane, systems, labels and lanes.
On small screens a short leader can point to a clear frontier segment.
These display positions imply no seats or assignments. When editing them,
run the offline tests and inspect both camera presets with the sidebar open
and closed.

The owner supplied [ArclightEscutcheon.webp](public/heraldry/ArclightEscutcheon.webp)
in `ArclightEscutcheon.zip` for this Atlas. The artwork represents the entire
Grand Duchy. Its provenance is separate from Taiyi-94’s MIT-licensed code.
The bundled transparent WebP is unchanged (920 × 1093, 32,448 bytes).
Verify with `sha256sum public/heraldry/ArclightEscutcheon.webp` against
`98998795eed6b72856961f669cacc18e64312e2d6accd5a6a4151f1ecbd10fd3`.

There are no individual duchy arms in this release. For future approved
artwork, document its provenance, verify the local asset and associate it
optionally by the stable key `arclight`, `devoid` or `march` in
`src/territories.json`. Keep the existing name and swatch when absent and
only request a file if an association exists.

## Political data

Article IV of the Constitution of the Grand Duchy of Arclight defines the
three Great Peerages and assigns nine sectors. The 54 individual systems in
[src/territories.json](src/territories.json) are a working interpretation
based on the connected group containing AM-783 within those sectors at
`84a6ef4d01d583d0a1e443a9787e5046e59693b5`. The explicit list stays fixed
when game connections or names change. Eleven disconnected systems sharing
those prefixes and all of HY remain outside the assignment. The rings imply
no ownership of player assets. Luminary is the alternate designation for
Devoid.

To amend an assignment, move or edit its quoted full NaturalId in the
appropriate duchy’s sector array. Preserve leading zeros, keep the stable
duchy key and store any alternate designation separately from the
constitutional name. Update the expected counts and exclusions in
[src/App.test.js](src/App.test.js) for reviewed changes and rerun the checks.
Validation requires a unique matching SystemId in both bundled JSON snapshots
and one SVG rectangle with that exact ID. The app skips invalid matches,
flags an incomplete layer and logs details to the console.

## The Void and the Arclight claim

**The Void (HY)** · **De facto independent state** · **7 systems**

The Void governs its own affairs. It lies outside the three duchies of Arclight.

Select HY-393 and choose **Explore Void**, or open **The Void (HY)** under
**Neighbours** in the directory. **All duchies** returns to the directory
from any selected system. **Focus Void** fits the sector and reveals the
map on a phone. Reopen **System details** to resume the profile. **Back**
restores the previous panel and focus. **Fit Arclight** restores the
regional view. During pathfinding you can browse and focus without adding
waypoints.

In **Legend**, **Neighbours** starts on and **Arclight claim** starts off.
The switches are independent. The claim adds long amber dashes with
**Borders** and diagonal hatching with **Shading**. **Labels** controls
the neutral “The Void · HY” caption. Opening the profile or expanding
its **Arclight claim** note leaves the map settings unchanged. The note reads
“The Grand Duchy of Arclight has asserted a claim to the Void.”

### Revising a designation

Edit [src/specialTerritories.json](src/specialTerritories.json). Each record
needs a unique stable ID, name, short name, caption, status, public
description, sector, exact codes, expected SectorId and explicit polygonId.
Only include an optional HTTPS `source` after verifying it is public.
Keep presentation in [SpecialMap.jsx](src/components/SpecialMap.jsx).
Use `neighbour` with an optional nonempty `polity`, `dependency` with an `authority` and
explicit `relationship`, or `special` with its own `label`. The optional
`claim` object holds a separate `name`, `claimant` and `description`.
Removing it leaves the neighbour profile and geography intact. Keep these
records separate from Article IV assignments and the College contract.

HY lists HY-239, HY-393, HY-456, HY-608, HY-784, HY-865 and HY-976.
Both snapshots give `sector-110`. The SVG uses `sector-sector-110` and
`text_sector-sector-110`. Preserve the doubled prefix. The original
eight-vertex polygon slightly overlaps SL, UQ and EL. An even-odd clip
excludes the corrected Arclight frontier from both the hatch and stroke,
including when ordinary borders or shading are hidden.

Rerun the checks above and update the reviewed fixtures when mappings
change. Verify both snapshots, exact SVG IDs, all listed centres and zero
foreign centres, the three overlap samples, and the unchanged ducal totals.
Check the legend and callout at regional and full zoom, route protection,
phone navigation and gateway restoration. If geometry or the frontier
fails validation, the Atlas warns separately, withholds the affected
graphics and disables focus. Resolved choices remain available.

## Borders and validation

The Atlas joins each listed SystemId to the SectorId agreed by
`public/prun_universe_data.json` and `public/systemstars.json`. All members
of a sector must identify the same polygon in
`public/PrUn_universe_map_normalized.svg`. The drawing never assigns systems.

[src/utils/borders.js](src/utils/borders.js) corrects three junctions on
copies of the source polygons. AM and UQ meet the existing OF corner to
remove a crossing. OF gains the AM/HM corner and SL gains the OF/UQ corner
to close two triangular gaps. These edits check neighbouring vertices in
either winding and accept already corrected shapes. The source SVG stays
unchanged. The renderer temporarily replaces the nine backgrounds and
traces each undirected edge once beneath the game labels and routes.

Run the test command above after changing membership or replacing the SVG.
It checks both snapshots, all system centres, the nine polygon joins, the
closed perimeter, junctions and edge ownership. The reference drawing has
237 exterior, 29 inter-duchy and 40 intra-duchy segments before joining.
If geometry fails validation, inspect the console for the affected ID or
coordinates. Compare the new polygon and its neighbours before revising a
repair or the expected counts. The Atlas keeps the base map and valid rings,
and **Fit Arclight** falls back to those rings.

## Original project notes

### Taiyi's Prosperous Universe Map
An interactive, data-rich visualization of the Prosperous Universe game world. 
This project provides a user-friendly interface for exploring star systems, planets, and their resources, 
with features including:

* Interactive SVG-based map of the game universe
* Detailed information panels for each star system and planet
* Pathfinding functionality to plot routes between systems
* Visual indicators for planet tiers and available facilities
* Integration with game data for up-to-date information on resources and COGC programs
* React-based UI with D3.js for smooth interactions and animations

Perfect for players looking to plan their interstellar trade routes or for those curious about the vast 
Prosperous Universe game world. Contributions welcome!

### Updating the Atlas data

The 08A–08C workflows above govern changes to packaged data. Preserve
the curated star enrichment, aliases, graph and SVG. Runtime releases only
cover Gateways, planet program and facility evidence, and workforce. See
the [08E operator guide](docs/atlas-08e/) for validation and recovery.

### Tech Stack:

* React
* D3.js
* SVG
* Tailwind CSS

### Getting Started with Create React App

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

### Available Scripts

In the project directory, you can run:

#### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.

The page will reload when you make changes.\
You may also see any lint errors in the console.

#### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

#### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

#### Changing the homepage:

By default this will assume you are hosting the map at the root of your webserver. To change that, adjust the homepage field in your package.json file before building.

#### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can't go back!**

If you aren't satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you're on your own.

You don't have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn't feel obligated to use this feature. However we understand that this tool wouldn't be useful if you couldn't customize it when you are ready for it.

### Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

#### Code Splitting

This section has moved here: [https://facebook.github.io/create-react-app/docs/code-splitting](https://facebook.github.io/create-react-app/docs/code-splitting)

#### Analyzing the Bundle Size

This section has moved here: [https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size](https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size)

#### Making a Progressive Web App

This section has moved here: [https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app](https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app)

#### Advanced Configuration

This section has moved here: [https://facebook.github.io/create-react-app/docs/advanced-configuration](https://facebook.github.io/create-react-app/docs/advanced-configuration)

#### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

#### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)
