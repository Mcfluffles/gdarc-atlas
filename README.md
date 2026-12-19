# The Grand Ducal Atlas

This [Grand Duchy of Arclight](https://gdarc.space/) fork of
[Taiyi-94’s Prosperous Universe Map](https://github.com/Taiyi-94/prun_universe_map)
adds a political layer to the Prosperous Universe game map. The original map
is copyright © 2024 Taiyi-94 and distributed under the [MIT License](LICENSE).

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
Devoid, reflecting Mcfluffles’ style of Duke of Luminary.

To amend an assignment, move or edit its quoted full NaturalId in the
appropriate duchy’s sector array. Preserve leading zeros, keep the stable
duchy key and store any alternate designation separately from the
constitutional name. Update the expected counts and exclusions in
[src/App.test.js](src/App.test.js) for reviewed changes and rerun the checks.
Validation requires a unique matching SystemId in both bundled JSON snapshots
and one SVG rectangle with that exact ID. The app skips invalid matches,
flags an incomplete layer and logs details to the console.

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

### Updating the PRUN data:

* Replace `public/prun_universe_data.json` with the contents from the FIO endpoint: https://rest.fnar.net/systemstars
* Replace `public/planet_data.json` with the contents of: https://rest.fnar.net/planet/allplanets/full
* `public/systemstars.json` is an edited version of `prun_universe_data` that has star luminosity - this is manually added, the data is in FIO for individual stars, like https://rest.fnar.net/systemstars/star/HM-223. This is not expected to change very often therefore this file can remain static unless new systems are added to the game.
* At the moment the PrUn_Universe_map svg files need to be hand edited in inkscape with new data.
* `public/gateways.json` is hand created until an endpoint becomes available.
* `public/population_data.json` - Server side script which regularly calls "https://rest.fnar.net/csv/infrastructure/allreports" and saves only the last, relevant entry and saves it to the population_data.json
* Run the python script  `parse_svg.py` to extract positions in the SVG into `graph_data.json`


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
