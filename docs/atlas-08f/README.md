# Atlas 08F · Chamber programs and upkeep

## Reading the map

Choose the Chamber map view independently of search. **COGC programs** places rings around matching systems. **Filter** applies the chosen program to the search itself, including when coloring by upkeep. **Upkeep filters** work in either view. Select any combination of states, optionally restrict to stale data and combine with a program, resource, territory or facility. A single planet must satisfy all groups. Clear removes chamber selections and overlays.

**COGC upkeep** shows the most urgent matching planet in each system. The legend counts planets. A number beside a symbol counts multiple matches. A dashed underline flags a stale member. Open system details for each matching card and expand **Upkeep** by keyboard or tap. Given is the contribution total. Left is the positive shortfall, floored at zero.

| Marker in priority order | Meaning |
| --- | --- |
| ✕ Inactive | Explicit or credible carried inactivity. Expand to see the independent bill. |
| ▲ Overdue | Deadline reached with a shortfall. Operation may be interrupted. |
| ◆ Due soon | Outstanding with up to 48 hours remaining. |
| ? Unknown | No complete, usable bill. |
| ◷ Awaiting update | Deadline reached with the last bill covered. |
| ■ Open | Outstanding with more than 48 hours remaining. |
| ● Funded | All four quantities met before the deadline. |

## Evidence policy

[FIOAPI's chamber writer](https://gitlab.com/fnar/fio/fioapi/-/blob/dcca2436be0dabcd5ea1db17fea9fdba79f17157/FIOAPI/Controllers/PlanetController.cs#L441-515) and [general writer](https://gitlab.com/fnar/fio/fioapi/-/blob/dcca2436be0dabcd5ea1db17fea9fdba79f17157/FIOAPI/Controllers/PlanetController.cs#L200-268) explain why a window can exist with a missing summary. The actual sequence of upstream writes is unknown. See also the [project handbook](https://handbook.apex.prosperousuniverse.com/wiki/planetary-projects/).

- Select one distinct UTC interval with start inclusive and end exclusive. Include named selections even with null, UNKNOWN or a missing end. The minimum .NET date is missing. Expired summaries are history. Conflicting current type, real end or overlapping windows need review. The earliest distinct later interval can repeat the same program. Tied incompatible upcoming starts are left unresolved.
- A current INACTIVE report takes priority even with a leftover end. Keep the selected window visible. On missing type, retain the last distinct explicit report per PlanetId. Its Atlas receipt may inform status for at most 48 hours from first sighting, capped by the applicable period and supersession. With no period, a report cannot carry into one beginning after receipt. Removal clears the extension. Legacy undated evidence is historical only. Neither a generic Timestamp update nor a cache hit refreshes a receipt.
- A selected program alone proves no operating bonus. An unpaid deadline excludes default program hits unless a distinct, still-credible matching active report with matching period end was first seen at or after that deadline. In that case flag possible outdated billing. Atlas sees feed receipts, never the exact game observation time. Use the game for verification.
- The card distinguishes the general planet source time, bill and explicit evidence receipts, latest successful layer check and local evaluation. Stale means a planet layer older than 48 hours (08E), a general source older than 30 days or an unchanged bill seen at least 48 hours ago. This flags age independently of the due-soon rule and never asserts inactivity. The static fallback lacks projected bills.
- Use only the existing daily planets response. Bills must contain DW, MCG, PE and RAT exactly once with a common timezone-qualified deadline. Required quantities are positive safe integers capped at 1,000,000 per material as a sanity check. Contributions must be nonnegative safe integers. Overpayment is allowed. Normalize to UTC and fixed ticker order. Discard all other fields. A bad bill is Unknown. Missing, malformed and held inputs have separate counters. Reject widespread corruption (more than 5% malformed, allowing one isolated error), valid coverage below half of chambers or below 90% of previous bills. Keep the existing 95% layer gates. These are conservative initial Atlas safeguards. Investigate rejections before adjusting them.

## Upgrade of an existing 08E installation

Keep the [08E service settings](../atlas-08e/), same repository root and single private worker with the existing volume at /data. No new environment variables, services, jobs or FNAR requests. Keep the web Dockerfile, worker Dockerfile.snapshots, SNAPSHOT_UPSTREAM, SNAPSHOT_DIR, SNAPSHOT_ENABLED and private port unchanged. Gateway refresh remains hourly, planets and workforce daily.

1. Before rollout record the existing worker's `node worker/server.mjs status`, including generation, key, paused state, attempts, due times, holds and retained IDs. Secure a volume backup. An active head can age out once three newer generations exist and it is over an hour old. For a controlled maintenance window use `node worker/server.mjs pause` and wait for the writer to finish.
2. Roll out the web first. Check /, /gateways.json, Data status and an existing system. Old manifests work immediately. Legacy chambers have unknown bills unless inactivity takes priority. The reviewed static files and compatibility key do not change.
3. Roll out the worker on the **same volume**. Verify /health privately and compare status with step 1 before resuming. Preserve a previously paused installation. If paused for this rollout, use `node worker/server.mjs resume`. No seeding, reset, database rewrite or forced fetch. The next due, successful planets job supplies upkeep. Cache holds can delay that job.
4. Inspect attempts.planets.outcome, success, checked, review.bills, missing, invalid, held and holds. Expect ok, checked equal to layers.planets.digest and a new digest on first enrichment. Read /atlas-snapshots/manifest.json and /atlas-snapshots/DIGEST.json on the web service, verify SHA-256 against the reference, schema 1, chambers.version 1 and one joined row per chamber. Confirm Data status and expand a known complete bill after tab resume or the next visible 15-minute poll. Data can differ from the fixture screenshots. Rejected jobs retain the previous layer.
5. For rollback, pause and inspect retained IDs. Run `node worker/server.mjs rollback GENERATION_ID` for the verified pre-upgrade generation. This publishes a paused head for **all layers**. Verify its digests, then revert the worker and web to the previous reviewed images as needed. Keep the volume. Resume only after verification and only if previously running. If the generation aged out use the pre-rollout backup with the worker stopped. For immediate web isolation unset SNAPSHOT_UPSTREAM and restart web to use the bundle.

The content-addressed daily file keeps the exact 08E data array and adds a sibling chambers section under the same digest. Old readers consume data alone. New readers validate the version, exact fields, receipt bounds, unique join and bill before merging. Old workers can read and roll back the new file. A subsequent 08E planet publication can omit the extension, so preserve the prior generation or backup if downgrading. A new generic timestamp cannot roll back an independently dated bill. At equal source time facility ties still reject, duplicate intervals collapse and additive history, missing-field enrichment, monotone contributions and later bills or matching newer summaries may advance. Ambiguous history, summary or bill changes hold that planet with a counted reason.

## Offline verification

Use Node 24 from the repository root and a fresh temporary directory. The version check loads the merged 08E worker, resolver and browser directly from that commit. It writes a real temporary store, upgrades it at the same planet timestamp, exercises both reader combinations, rolls back from the older worker and reopens under 08F. No network or production database is needed for the fixtures.

```sh
npm ci
npm run atlas:test
CI=true npm test -- --watchAll=false --runInBand
node --test tests/snapshots/*.test.mjs
old=$(mktemp -d)
git archive 11694205295cbb58fcfc85462d656f7839271318 worker scripts/atlas-data src/utils | tar -x -C "$old"
node tests/snapshots/mixed.mjs "$old"
node tests/snapshots/measure.mjs
npm run build
docker build -t atlas-web:08f .
docker build -f Dockerfile.snapshots -t atlas-worker:08f .
node scripts/smoke-image.mjs atlas-web:08f
```

Follow the [08E local two-service demonstration](../atlas-08e/) with the 08F tags. The local planets demo uses the reduced public records and synthetic regional bills. Never seed production from this directory. Exercise disabled, enabled, unavailable and recovered proxy states with tests/snapshots/proxy.mjs. Use a fixture clock near 24 Dec 2026 06:48:22 UTC for comparable UI results.

| Frozen input at 06:48:22 UTC | 08E default named matches | 08F named matches | Construction |
| --- | ---: | ---: | ---: |
| Reviewed bundle, no bills | 77 | 538 | 5 → 51 |
| Regional fixture | 76 | 451 | 5 → 42 |

Both runs covered 823 chambers. The bundle had 30 inactive and 793 unknown bills by primary state. The regional fixture counted 30 inactive, 133 overdue, 131 due soon, 135 unknown, 134 awaiting update, 129 open and 131 funded. It projected 685 bills with 138 missing, zero malformed and zero holds. Three missing bills belonged to inactive chambers. The full 4,576-planet release with bills on every chamber was 2,769,680 bytes against a 16 MiB cap. No live billing totals are inferred from these tests.

Gallus matched Construction and showed Construction next. Its four shortfalls were DW 30, MCG 40, PE 40 and RAT 20. Due soon began 25 Dec 11:50:08.743 UTC, the program advanced at 22:08:37.842 UTC, and an unchanged bill became overdue 27 Dec 11:50:08.743 UTC. YW-685b stayed inactive despite Resource Extraction. JS-572c remained searchable after the null update with the earlier receipt intact.

### Local Chromium captures

The following screenshots use offline fixtures with mock College responses. The dates on the cards distinguish local check times from supplied source times.

| View | 1440 × 900 | 390 × 844 |
| --- | --- | --- |
| Gallus | [Desktop](gallus-1440.webp) | [Phone](gallus-390.webp) |
| Explicit inactive chamber | [Desktop](inactive-1440.webp) | [Phone](inactive-390.webp) |
| Regional upkeep | [Desktop](overlay-1440.webp) | [Phone](overlay-390.webp) |
| Multi-select filters | | [Phone](filters-390.webp) |
