import { useSnapshots } from "./contexts/useSnapshots";
import fs from 'fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import * as d3 from 'd3';
import { GraphContext } from './contexts/GraphContext';
import { SearchContext, SearchProvider } from './contexts/SearchContext';
import { SelectionContext } from './contexts/SelectionContext';
import { CogcOverlayProvider, groupChambers } from './contexts/CogcOverlayContext';
import { DataPointContext } from './contexts/DataPointContext';
import { MapModeProvider } from './contexts/MapModeContext';
import StandardControls from './components/StandardControls';
import Sidebar, { WorkforceIcon } from './components/Sidebar';
import { planetCode, scopeResults } from './utils/searchFilters';
import { resolveTerritories } from './utils/territories';
import { addMouseEvents } from './utils/svgUtils';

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

function ControlsWithSnapshots({ data }) {
  const snapshots = useSnapshots(Object.values(data.universeData).flat(), Object.values(data.planetData).flat(), null);
  return <GraphContext.Provider value={{ ...data, network:snapshots.network }}>
    <MapModeProvider><StandardControls /></MapModeProvider>
  </GraphContext.Provider>;
}

async function mount(data = graph, controls = false) {
  let current;
  render(
    <GraphContext.Provider value={data}>
      <SearchProvider>
        <SearchContext.Consumer>{value => { current = value; return null; }}</SearchContext.Consumer>
        {controls && <SelectionContext.Provider value={{}}>
          <CogcOverlayProvider>
            <DataPointContext.Provider value={{}}>
              <ControlsWithSnapshots data={data} />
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

test.each(['08A', '08B'])('%s realm snapshot yields reviewed planet and system counts in unified search', async version => {
  const additions = require('./__fixtures__/atlas-08b-facility-additions.json');
  const read = file => fs.readFileSync('public/' + file, 'utf8');
  const universe = JSON.parse(read('prun_universe_data.json'));
  const stars = JSON.parse(read('systemstars.json'));
  const svg = new DOMParser().parseFromString(read('PrUn_universe_map_normalized.svg'), 'image/svg+xml').documentElement;
  const data = { materials: JSON.parse(read('material_data.json')), planetData: {}, universeData: {} };
  for (const row of universe) data.universeData[row.SystemId] = [row];
  for (const planet of JSON.parse(read('planet_data.json'))) {
    // Replay the pre-refresh realm with just the reviewed facility deltas removed.
    for (const [field, codes] of Object.entries(additions)) {
      if (codes.includes(planet.PlanetNaturalId)) {
        expect(planet[field]).toBe(true);
        if (version === '08A') planet[field] = false;
      }
    }
    (data.planetData[planet.SystemId] ||= []).push(planet);
  }
  const app = await mount(data);
  app.resolve(resolveTerritories(universe, stars, svg).members);
  for (const [term, facility, planets, systems, codes, territory = 'realm'] of version === '08A' ? [
    ['', 'HasLocalMarket', 49, 31],
    ['', 'HasWarehouse', 53, 31],
    ['', 'HasAdministrationCenter', 45, 26],
    ['', 'HasShipyard', 2, 2, ['AM-783c', 'EL-179g']],
    ['HE3', null, 6, 6],
    ['HE3', 'HasWarehouse', 1, 1, ['OF-504f']],
    ['HE3', 'HasWarehouse', 1, 1, ['OF-504f'], 'march'],
    ['AMM', 'HasLocalMarket', 9, 8]
  ] : [
    ['', 'HasLocalMarket', 62, 37],
    ['', 'HasWarehouse', 65, 38],
    ['', 'HasAdministrationCenter', 65, 37],
    ['', 'HasShipyard', 4, 4, ['AM-783c', 'EL-179g', 'HM-301b', 'OF-185b']],
    ['HE3', null, 6, 6],
    ['HE3', 'HasWarehouse', 1, 1, ['OF-504f']],
    ['HE3', 'HasWarehouse', 1, 1, ['OF-504f'], 'march'],
    ['AMM', 'HasLocalMarket', 11, 10]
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

test('local name and alias collisions preserve code priority and never conflate duchies', async () => {
  const app = await mount({ ...graph, universeData: {
    west: [{ NaturalId: 'SL-132', Name: 'Luminary', Aliases: ['Old light'] }],
    east: [{ NaturalId: 'SL-806', Name: 'Old light', Aliases: ['SL-132', 'Luminary'] }]
  } });
  for (const term of ['SL-132', 'Luminary']) {
    expect(app.state().generateLocalSuggestions(term)[0].text).toBe('SL-132');
    await app.run(term);
    expect(app.state().searchResults).toEqual([{ type: 'system', id: 'west' }]);
  }
  expect(app.state().generateLocalSuggestions('Old light').map(r => r.text)).toEqual(['SL-806', 'SL-132']);
  await app.run('Devoid');
  expect(app.state().searchResults).toEqual([]);
});

test('program filtering expires without data reload and leaves general chambers searchable', async () => {
  const end = Date.now() + 1000;
  const row = planet('OF-259a', { HasChamberOfCommerce: true, CurrentCOGCProgram: 'A',
    CurrentCOGCProgramEndTime: new Date(end).toISOString(),
    COGCPrograms: Object.freeze([{ ProgramType: 'A', StartEpochMs: end - 2000, EndEpochMs: end }]) });
  const app = await mount({ ...graph, planetData: { west: [row, { ...row, PlanetNaturalId: 'OF-259b', CurrentCOGCProgram: null, CurrentCOGCProgramEndTime: null }] } });
  app.filter({ cogcProgram: ['A'] });
  await app.run('Trinity');
  expect(app.state().searchResults).toHaveLength(2);
  const calls = global.fetch.mock.calls.length;
  await act(async () => jest.advanceTimersByTime(1100));
  await tick();
  expect(app.state().searchResults).toEqual([]);
  app.filter({ cogcProgram: ['ALL'] });
  await tick();
  expect(app.state().searchResults).toHaveLength(2);
  expect(global.fetch).toHaveBeenCalledTimes(calls);
});

test('keyboard workforce distinguishes missing from a dated stale zero', () => {
  const icon = data => <WorkforceIcon planetId="a" populationData={data} now={Date.UTC(2026, 11, 24)} />;
  const { rerender } = render(icon({}));
  fireEvent.focus(button('Workforce'));
  expect(screen.getByRole('status')).toHaveTextContent('unknown');
  rerender(icon({ a: { Timestamp: Date.UTC(2026, 0, 1), Workforce: {} } }));
  expect(screen.getByRole('status')).toHaveTextContent('Population: 0');
  expect(screen.getByRole('status')).toHaveTextContent('2026-01-01 UTC · Stale');
  fireEvent.keyDown(button('Workforce'), { key: 'Escape' });
  expect(screen.queryByRole('status')).toBeNull();
});

test('hover renders literal names and the same confirmed interval as search', async () => {
  const markup = '<img src=x onerror="alert(1)">';
  const now = Date.now();
  const row = planet('OF-259a', {
    PlanetName: markup, HasChamberOfCommerce: true, CurrentCOGCProgram: 'A',
    CurrentCOGCProgramEndTime: new Date(now + 1000).toISOString(),
    COGCPrograms: Object.freeze([{ ProgramType: 'A', StartEpochMs: now, EndEpochMs: now + 1000 }])
  });
  const { container } = render(<svg><g><rect id="west" x="0" y="0" width="15" height="15" /></g></svg>);
  const clear = addMouseEvents(d3.select(container.querySelector('g')), [], [], false, 'A', 'standard', {},
    { west: [{ Name: markup, NaturalId: 'OF-259' }] }, 'ALL', now, { west: Object.freeze([row]) });
  fireEvent.mouseOver(container.querySelector('rect'));
  await act(async () => jest.advanceTimersByTime(420));
  const panel = document.querySelector('.info-panel');
  expect(panel).toHaveTextContent(markup);
  expect(panel).toHaveTextContent('Upkeep · Unknown');
  expect(panel.querySelector('img')).toBeNull();
  clear();
});

test('upkeep, program, resources, facility and territory intersect per planet and count once', async () => {
  const now = Date.now();
  const make = (code,type,due,warehouse) => planet(code,{
    SystemId:'west',HasChamberOfCommerce:true,HasWarehouse:warehouse,Resources:[gas],
    COGCPrograms:[{ProgramType:type,StartEpochMs:now-10000,EndEpochMs:now+86400000}],
    COGCUpkeeps:['RAT','DW','PE','MCG'].map(Ticker=>({Ticker,Amount:30,CurrentAmount:0,
      DueDate:new Date(now+due).toISOString()}))
  });
  const west = [make('OF-259a','A',100000,true),make('OF-259b','B',-1,true),make('OF-259c','A',100000,false)];
  const app = await mount({...graph,planetData:{west}},true);
  app.resolve(members);
  app.filter({upkeep:['Overdue'],cogcProgram:['A'],territory:'march',facilities:['HasWarehouse']});
  await app.run('Trinity');
  expect(app.state().searchResults).toEqual([]);
  app.filter({upkeep:['Overdue','Due soon']});
  await app.run('HE3','Resource');
  const {chambers,searchResults} = app.state();
  expect(searchResults.map(planetCode)).toEqual(['OF-259a']);
  const overlay = groupChambers(chambers,[...searchResults,...searchResults],'A');
  expect(overlay.matches.size).toBe(1);
  expect(overlay.systems.get('west')).toMatchObject({count:1,state:'Due soon'});
  expect(groupChambers(chambers,null,'ALL').systems.get('west')).toMatchObject({count:3,state:'Overdue'});
  fireEvent.change(screen.getByLabelText('Chamber map'),{target:{value:'upkeep'}});
  fireEvent.click(screen.getByLabelText('Stale only'));
  await tick();
  expect(app.state().searchResults).toEqual([]);
  click('Clear');
  expect(app.state().filters).toMatchObject({upkeep:[],cogcProgram:[],staleOnly:false});
  expect(app.state().mode).toBe('off');
});

test('running search crosses the due-soon threshold, deadline and tab resume without fetching',async()=>{
  const start = Date.now();
  const bill = ['DW','MCG','PE','RAT'].map(Ticker=>({Ticker,Amount:2,CurrentAmount:1,
    DueDate:new Date(start+48*3600000+1000).toISOString()}));
  const p = planet('OF-259a',{HasChamberOfCommerce:true,COGCUpkeeps:bill,UpkeepSeenAt:start});
  const app = await mount({...graph,planetData:{west:[p]}});
  app.filter({upkeep:['Due soon']});
  await app.run('Trinity');
  const calls = global.fetch.mock.calls.length;
  expect(app.state().searchResults).toHaveLength(0);
  await act(async()=>jest.advanceTimersByTime(1000));
  await tick();
  expect(app.state().searchResults).toHaveLength(1);
  jest.setSystemTime(start+48*3600000+1000);
  act(()=>document.dispatchEvent(new Event('visibilitychange')));
  await tick();
  expect(app.state().searchResults).toHaveLength(0);
  app.filter({upkeep:['Overdue'],staleOnly:true});
  await tick();
  expect(app.state().searchResults).toHaveLength(1);
  expect(global.fetch).toHaveBeenCalledTimes(calls);
});
