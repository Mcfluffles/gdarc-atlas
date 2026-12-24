import fs from 'fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import * as d3 from 'd3';
import { GraphContext } from './contexts/GraphContext';
import { SearchContext, SearchProvider } from './contexts/SearchContext';
import { SelectionContext } from './contexts/SelectionContext';
import { CogcOverlayProvider } from './contexts/CogcOverlayContext';
import { DataPointContext } from './contexts/DataPointContext';
import { MapModeProvider } from './contexts/MapModeContext';
import StandardControls from './components/StandardControls';
import Sidebar from './components/Sidebar';
import { planetCode, scopeResults } from './utils/searchFilters';
import { resolveTerritories } from './utils/territories';

jest.mock('d3', () => require('../node_modules/d3/dist/d3.min.js'));

const originalFetch = global.fetch;
const originalCSS = global.CSS;
beforeEach(() => {
  jest.useFakeTimers();
  global.CSS = { escape: require('css.escape') };
  global.fetch = jest.fn(async url => {
    if (url.endsWith('/plots_data.json')) return { ok: true, json: async () => ({}) };
    if (url.endsWith('/gateways.json')) return { ok: true, json: async () => [] };
    throw new Error('Unexpected lookup ' + url);
  });
});
afterEach(() => {
  jest.useRealTimers();
  global.fetch = originalFetch;
  global.CSS = originalCSS;
});

const gas = { MaterialId: 'gas', Factor: .25, ResourceType: 'GASEOUS' };
const planet = (PlanetNaturalId, fields) => ({
  PlanetNaturalId, PlanetName: PlanetNaturalId, Gravity: 1, Pressure: 1,
  Temperature: 10, Surface: true, Resources: [], ...fields
});
const graph = {
  materials: [{ Ticker: 'HE3', Name: 'heliumThree', CategoryName: 'gases', MaterialId: 'gas' }],
  universeData: {
    west: [{ Name: 'Trinity', NaturalId: 'OF-259' }],
    east: [{ Name: 'Arclight', NaturalId: 'AM-783' }],
    outside: [{ Name: 'HY-393', NaturalId: 'HY-393' }],
    excluded: [{ Name: 'Krupp', NaturalId: 'OF-375' }]
  },
  planetData: {
    west: [
      planet('OF-259a', { Resources: [gas], HasWarehouse: 1 }),
      planet('OF-259b', { HasWarehouse: true, HasShipyard: true }),
      planet('OF-259c', { HasShipyard: true, Resources: [gas] })
    ],
    east: [planet('AM-783a', { HasWarehouse: true, Resources: [gas] })],
    outside: [planet('HY-393a', { HasWarehouse: true })],
    excluded: [planet('OF-375a', { HasWarehouse: true })]
  }
};
const members = new Map([['west', { duchyKey: 'march' }], ['east', { duchyKey: 'arclight' }]]);
const button = name => screen.getByRole('button', { name });
const click = name => fireEvent.click(button(name));
const highlights = () => d3.selectAll('.search-highlight').nodes().map(n => n.id);
const tick = () => act(async () => { jest.advanceTimersByTime(150); });

async function mount(data = graph, controls = false) {
  let current;
  render(
    <GraphContext.Provider value={data}>
      <SearchProvider>
        <SearchContext.Consumer>{value => { current = value; return null; }}</SearchContext.Consumer>
        {controls && <SelectionContext.Provider value={{}}>
          <CogcOverlayProvider>
            <DataPointContext.Provider value={{}}>
              <MapModeProvider><StandardControls /></MapModeProvider>
            </DataPointContext.Provider>
          </CogcOverlayProvider>
        </SelectionContext.Provider>}
        <div id="map-container"><svg><g>
          {Object.keys(graph.universeData).map(id => <rect key={id} id={id} x="1" y="1" width="15" height="15" />)}
          <path id="lane" stroke="orange" />
        </g></svg></div>
      </SearchProvider>
    </GraphContext.Provider>
  );
  await tick();
  return {
    state: () => current,
    resolve: map => act(() => current.setMembers(map)),
    filter: patch => act(() => current.updateFilters({ ...current.filters, ...patch })),
    run: (text, category = 'General') => act(async () => {
      await current.executeUnifiedSearch({ text, category });
    })
  };
}

test('controls refine the existing search, summarize and clear a pending debounce', async () => {
  const app = await mount(graph, true);
  app.resolve(members);
  expect(highlights()).toEqual([]);
  click('Advanced Options');
  const territory = screen.getByLabelText('Territory');
  expect(territory).toHaveValue('all');
  expect(screen.getByRole('option', { name: /Grand Duchy of Arclight/ })).toHaveValue('realm');
  expect(screen.getByRole('option', { name: 'Duchy of Arclight' })).toHaveValue('arclight');
  expect(screen.getByRole('group', { name: 'Facilities' })).toHaveAccessibleDescription(/same planet/);
  expect(screen.getAllByRole('option').filter(o => o.selected && o.value === 'all')).toHaveLength(1);
  fireEvent.change(territory, { target: { value: 'march' } });
  click('Warehouse');
  expect(button('Warehouse')).toHaveAttribute('aria-pressed', 'true');
  await tick();
  expect(highlights()).toEqual(['west']);
  click('Hide Advanced');
  expect(screen.getByRole('status')).toHaveTextContent('Duchy of the March · Warehouse');
  click('Advanced Options');
  click('1★');
  click('Shipyard');
  click('Clear');
  await tick();
  expect(app.state().filters).toMatchObject({ minStars: 1, territory: 'all', facilities: [] });
  expect(app.state().searchResults).toEqual([]);
  expect(highlights()).toEqual([]);
  expect(d3.select('#lane').attr('stroke')).toBe('orange');
});

test('all systems includes HY and lookalikes, a pending or partial join fails closed and updates', async () => {
  const app = await mount();
  await app.run('');
  expect(highlights()).toEqual(['west', 'east', 'outside', 'excluded']);
  app.filter({ territory: 'realm' });
  await tick();
  expect(highlights()).toEqual([]);
  app.resolve(new Map([['west', members.get('west')]]));
  await tick();
  expect(highlights()).toEqual(['west']);
  app.resolve(members);
  await tick();
  expect(highlights()).toEqual(['west', 'east']);
  app.filter({ territory: 'march' });
  await tick();
  await app.run('Trinity', 'System');
  expect(app.state().searchResults).toEqual([{ type: 'system', id: 'west' }]);
  await app.run('Krupp', 'System');
  expect(highlights()).toEqual([]);
});

test('a sibling warehouse, missing flag or truthy number cannot qualify a deposit', async () => {
  const app = await mount();
  await app.run('HE3', 'Resource');
  expect(highlights()).toEqual(['west', 'east']);
  app.filter({ facilities: ['HasWarehouse'] });
  await tick();
  expect(app.state().searchResults).toEqual([expect.objectContaining({
    type: 'material', id: 'gas', planetId: 'AM-783a', systemId: 'east', factor: .25
  })]);
  expect(highlights()).toEqual(['east']);
  expect(d3.select('.search-overlay-text').text()).toContain('25%');
  app.filter({ facilities: ['HasWarehouse', 'HasShipyard'] });
  await tick();
  expect(highlights()).toEqual([]);
  expect(d3.selectAll('.search-overlay-text').size()).toBe(0);
});

test('system and explicit planet hits share the same planet checks and deduplicate', async () => {
  const app = await mount();
  app.filter({ facilities: ['HasShipyard', 'HasWarehouse'] });
  await tick();
  for (const [text, category] of [['Trinity', 'System'], ['OF-259', 'System'], ['OF-259b', 'Planet']]) {
    await app.run(text, category);
    expect(app.state().searchResults).toEqual([{ type: 'planet', id: 'OF-259b', systemId: 'west' }]);
  }
  await app.run('OF-259c', 'Planet');
  expect(highlights()).toEqual([]);
  const direct = { type: 'planet', systemId: 'west', planetId: 'OF-259b' };
  const candidates = scopeResults([direct, { type: 'system', id: 'west' }], app.state().filters, members, graph.planetData);
  expect(candidates.filter(r => planetCode(r) === direct.planetId)).toEqual([direct]);
  app.filter({ planetType: ['Gaseous'] });
  await tick();
  await app.run('Trinity', 'System');
  expect(highlights()).toEqual([]);
});

test('company lookup is cached and restrictions use the base natural ID', async () => {
  const app = await mount();
  app.resolve(members);
  const response = { Code: 'ACME', Planets: ['OF-259a', 'OF-259b', 'HY-393a'].map(
    PlanetNaturalId => ({ PlanetNaturalId, PlanetId: 'opaque-' + PlanetNaturalId })) };
  fetch.mockResolvedValueOnce({ ok: true, json: async () => response });
  await app.state().fetchFioCompany('acme');
  await app.run('ACME', 'Corporation');
  expect(app.state().searchResults).toHaveLength(3);
  app.filter({ territory: 'march', facilities: ['HasWarehouse'] });
  await tick();
  expect(app.state().searchResults.map(planetCode)).toEqual(['OF-259b']);
  expect(highlights()).toEqual(['west']);
  expect(fetch).toHaveBeenCalledTimes(2); // plots and a single company lookup
});

test('an in-flight company lookup follows the latest restrictions without a second request', async () => {
  const app = await mount();
  app.resolve(members);
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  let pending;
  act(() => { pending = app.state().executeUnifiedSearch({ text: 'ACME', category: 'Corporation' }); });
  app.filter({ territory: 'march', facilities: ['HasWarehouse'] });
  await tick();
  await act(async () => {
    finish({ json: async () => ({ Planets: ['OF-259a', 'OF-259b', 'HY-393a'].map(PlanetNaturalId => ({ PlanetNaturalId })) }) });
    await pending;
  });
  expect(app.state().searchResults.map(planetCode)).toEqual(['OF-259b']);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('a late company response cannot resurrect cleared results', async () => {
  const app = await mount();
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  let pending;
  act(() => { pending = app.state().executeUnifiedSearch({ text: 'ACME', category: 'Corporation' }); });
  app.filter({ facilities: ['HasWarehouse'] });
  await tick();
  expect(fetch).toHaveBeenCalledTimes(2);
  act(() => app.state().clearSearch());
  await act(async () => {
    finish({ json: async () => ({ Planets: [{ PlanetNaturalId: 'OF-259b' }] }) });
    await pending;
  });
  await tick();
  expect(app.state().searchResults).toEqual([]);
  expect(highlights()).toEqual([]);
});

test('reviewed snapshots yield the expected planet and system counts in unified search', async () => {
  const read = file => fs.readFileSync('public/' + file, 'utf8');
  const universe = JSON.parse(read('prun_universe_data.json'));
  const stars = JSON.parse(read('systemstars.json'));
  const svg = new DOMParser().parseFromString(read('PrUn_universe_map_normalized.svg'), 'image/svg+xml').documentElement;
  const data = { materials: JSON.parse(read('material_data.json')), planetData: {}, universeData: {} };
  for (const row of universe) data.universeData[row.SystemId] = [row];
  for (const planet of JSON.parse(read('planet_data.json'))) {
    (data.planetData[planet.SystemId] ||= []).push(planet);
  }
  const app = await mount(data);
  app.resolve(resolveTerritories(universe, stars, svg).members);
  for (const [term, facility, planets, systems, codes, territory = 'realm'] of [
    ['', 'HasLocalMarket', 49, 31],
    ['', 'HasWarehouse', 53, 31],
    ['', 'HasAdministrationCenter', 45, 26],
    ['', 'HasShipyard', 2, 2, ['AM-783c', 'EL-179g']],
    ['HE3', null, 6, 6],
    ['HE3', 'HasWarehouse', 1, 1, ['OF-504f']],
    ['HE3', 'HasWarehouse', 1, 1, ['OF-504f'], 'march'],
    ['AMM', 'HasLocalMarket', 9, 8]
  ]) {
    app.filter({ territory, facilities: facility ? [facility] : [] });
    await app.run(term, term ? 'Resource' : 'General');
    const results = app.state().searchResults;
    expect(results).toHaveLength(planets);
    expect(new Set(results.map(r => r.systemId)).size).toBe(systems);
    expect(results.map(planetCode).sort()).toEqual(codes || expect.any(Array));
  }
});

test('help dismisses with Escape and expanding tools does not reload Gateway data', async () => {
  await mount(graph, true);
  const help = button('Symbol help');
  fireEvent.click(help);
  expect(help).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(screen.getByRole('region', { name: 'Symbol legend' }), { key: 'Escape' });
  expect(help).toHaveFocus();
  expect(help).toHaveAttribute('aria-expanded', 'false');
  click('Advanced Options');
  expect(button('Hide Advanced')).toHaveAttribute('aria-expanded', 'true');
  click('Warehouse');
  click('Hide Advanced');
  expect(screen.getByRole('status')).toHaveTextContent('Warehouse');
  expect(global.fetch.mock.calls.filter(([url]) => url.endsWith('/gateways.json'))).toHaveLength(1);
});

test('ending a route leaves the drawer closed until the next explicit star selection', async () => {
  const collapse = jest.fn();
  const drawer = (selectionRevision, isPathfindingEnabled) => (
    <GraphContext.Provider value={graph}>
      <SearchProvider>
        <SelectionContext.Provider value={{ selectedSystem: 'west', selectionRevision, isPathfindingEnabled }}>
          <CogcOverlayProvider>
            <MapModeProvider>
              <Sidebar members={members} isCollapsed setIsCollapsed={collapse} />
            </MapModeProvider>
          </CogcOverlayProvider>
        </SelectionContext.Provider>
      </SearchProvider>
    </GraphContext.Provider>
  );
  const { rerender } = render(drawer(1, true));
  await tick();
  rerender(drawer(2, true));
  rerender(drawer(2, false));
  expect(collapse).not.toHaveBeenCalled();
  rerender(drawer(3, false));
  expect(collapse).toHaveBeenCalledTimes(1);
  expect(collapse).toHaveBeenCalledWith(false);
});
