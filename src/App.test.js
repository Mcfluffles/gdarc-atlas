import { act } from 'react';
import DuchyBrowser from './components/DuchyBrowser';
import { GraphContext } from './contexts/GraphContext';
import { SelectionContext } from './contexts/SelectionContext';
import sample from './__fixtures__/atlas-peerages.json';
import { bounds, captions, containsCaption, crosses, labelRegions, placeLabels, viewport } from './utils/atlasLabels';
import { parsePoints, repairJunction, classifyEdges } from './utils/borders';
import { resetGraphState } from './utils/graphUtils';
import fs from 'fs';
import { fireEvent, render, screen } from '@testing-library/react';
import * as d3 from 'd3';
import Territories from './components/Territories';
import { DataPointContext } from './contexts/DataPointContext';
import duchies from './territories.json';
import records from './specialTerritories.json';
import { resolveSpecial } from './utils/specialTerritories';
import { symbols } from './components/SpecialMap';
import { mapIndex, resolveTerritories } from './utils/territories';

// CRA's Jest cannot parse D3's ESM entry. Exercise its shipped UMD build.
jest.mock('d3', () => require('../node_modules/d3/dist/d3.min.js'));

const read = file => fs.readFileSync('public/' + file, 'utf8');
const universe = JSON.parse(read('prun_universe_data.json'));
const stars = JSON.parse(read('systemstars.json'));
const svg = new DOMParser().parseFromString(read('PrUn_universe_map_normalized.svg'), 'image/svg+xml').documentElement;
const arclight = universe.find(s => s.Name === 'Arclight');
const resolve = (rows = universe, nodes = svg, data = duchies) => resolveTerritories(rows, stars, nodes, data);

test('each assignment joins both snapshots and exactly one SVG system', () => {
  const { members, errors } = resolve();
  expect(errors).toEqual([]);
  expect(members.size).toBe(54);
  const entries = [...members.values()];
  const counts = {};
  for (const { sector } of entries) counts[sector] = (counts[sector] || 0) + 1;
  expect(counts).toEqual({ AM: 8, YW: 6, OY: 5, SL: 6, EL: 4, DC: 4, UQ: 7, HM: 6, OF: 8 });
  expect(Object.values(duchies).map(d => entries.filter(m => m.duchy === d).length)).toEqual([19, 14, 21]);
  const codes = entries.map(m => m.code);
  expect(new Set(codes).size).toBe(54);
  expect(codes).toEqual(expect.arrayContaining(['AM-001', 'SL-006', 'UQ-010', 'DC-094']));
  for (const code of 'AM-371 AM-462 AM-628 OF-208 OF-375 OF-443 OF-586 OF-935 OY-036 OY-701 OY-799'.split(' ')) {
    expect(codes).not.toContain(code);
  }
  expect(codes.some(code => code.startsWith('HY-'))).toBe(false);
  expect(members.get(arclight.SystemId)).toMatchObject({ code: 'AM-783', duchy: duchies.arclight });
  expect(members.get(universe.find(s => s.Name === 'Trinity').SystemId)).toMatchObject({ code: 'OF-259', duchy: duchies.march });
  expect(entries.find(m => m.code === 'SL-006').duchy).toMatchObject({ name: 'Duchy of Devoid', designation: 'Luminary' });
  expect(duchies.arclight.designation).toBeNull();
});

test('bad records and duplicate assignments are diagnosed and skipped', () => {
  const rest = universe.filter(row => row !== arclight);
  for (const [extra, reason] of [
    [[], '0 matches'],
    [[arclight, arclight], '2 matches'],
    [[{ ...arclight, SystemId: '' }], 'missing'],
    [[{ ...arclight, SystemId: rest[0].SystemId }], 'duplicate'],
    [[{ ...arclight, SystemId: 'wrong' }], 'inconsistent']
  ]) {
    const { errors, members } = resolve([...rest, ...extra]);
    expect(errors.join()).toMatch(new RegExp('AM-783.*' + reason));
    expect(members.has(arclight.SystemId)).toBe(false);
  }
  const duplicate = { ...duchies, extra: { sectors: { AM: ['AM-783'] } } };
  expect(resolve(universe, svg, duplicate).errors).toEqual(['AM-783: duplicate territory assignment']);
});

test('path IDs containing a missing rectangle ID cannot replace it', () => {
  const copy = svg.cloneNode(true);
  const node = copy.querySelector('[id="' + arclight.SystemId + '"]');
  copy.appendChild(node.cloneNode());
  expect(resolve(universe, copy).errors.join()).toMatch(/AM-783.*2 nodes/);
  copy.lastChild.remove();
  node.remove();
  expect(resolve(universe, copy).errors.join()).toMatch(/AM-783.*0 nodes/);
});

function renderMap(node = svg.cloneNode(true), records = { universe, stars }) {
  const container = document.createElement('div');
  container.id = 'map-container';
  document.body.appendChild(container);
  container.appendChild(node);
  Object.defineProperty(node, 'viewBox', { value: { baseVal: { x: -1200, y: -1200, width: 2450, height: 2494 } } });
  node.getBoundingClientRect = () => ({ width: 1100, height: 700 });
  const zoom = d3.zoom().extent([[0, 0], [1100, 700]]).scaleExtent([1, 20]);
  const mapRef = { current: { svg: d3.select(node).call(zoom), g: d3.select(node), zoom } };
  const onMembers = jest.fn();
  const ui = (standard, data) => (
    <DataPointContext.Provider value={{ records: data }}>
      <Territories {...{ mapRef, onMembers, standard }} mapRenderKey={1} onCamera={jest.fn()} />
    </DataPointContext.Provider>
  );
  const { rerender, unmount } = render(ui(true, records));
  return {
    node, zoom, onMembers,
    update: (standard, data = records) => rerender(ui(standard, data)),
    dispose: () => { unmount(); container.remove(); }
  };
}

test('fitting, pan, route reset and layer preferences survive rerenders and mode changes', () => {
  const { node, zoom, update, dispose, onMembers } = renderMap();
  const count = selector => node.querySelectorAll(selector).length;
  const layers = (rings, lines, fills) => {
    expect(count('.territories circle')).toBe(rings);
    expect(count('.territories')).toBe(Number(!!rings));
    expect(count('.political-map')).toBe(Number(!!(lines || fills)));
    expect(count('.atlas-replaced')).toBe(lines || fills ? 9 : 0);
    expect(count('.atlas-borders')).toBe(lines);
    expect(count('.atlas-shading')).toBe(fills);
    expect(!!zoom.on('zoom.borders')).toBe(!!lines);
  };
  const toggle = label => fireEvent.click(screen.getByLabelText(label));
  const fitted = d3.zoomTransform(node);
  expect(fitted.k).toBeGreaterThan(1);
  layers(54, 1, 1);
  const lane = node.querySelector('path[id]');
  lane.setAttribute('stroke', 'red');
  resetGraphState(null, 'STANDARD');
  expect(lane.getAttribute('stroke')).toBe('#6e7980');
  expect(count('.political-map path[stroke]')).toBe(0);
  expect(node.querySelector('.atlas-sector')).not.toHaveAttribute('display');
  fireEvent.click(screen.getByText('Full universe'));
  expect(d3.zoomTransform(node).k).toBe(1);
  expect(node.querySelector('.atlas-sector')).toHaveAttribute('display', 'none');
  expect(screen.getByText('Sector · Hidden at this zoom')).toBeInTheDocument();
  const moved = d3.zoomIdentity.translate(64, 22).scale(5);
  act(() => { d3.select(node).call(zoom.transform, moved); });
  expect(screen.getByText('Sector · On')).toBeInTheDocument();
  toggle('Borders');
  layers(54, 0, 1);
  expect(screen.getByText('Frontier · Off')).toBeInTheDocument();
  toggle('Shading');
  layers(54, 0, 0);
  toggle('Borders');
  layers(54, 1, 0);
  toggle('Arclight territories');
  layers(0, 0, 0);
  expect(screen.getByLabelText('Borders')).toBeDisabled();
  expect(screen.getByText('Sector · Disabled')).toBeInTheDocument();
  toggle('Arclight territories');
  layers(54, 1, 0);
  for (let i = 0; i < 2; i++) {
    update(false);
    layers(0, 0, 0);
    update(true);
    layers(54, 1, 0);
  }
  toggle('Shading');
  layers(54, 1, 1);
  expect(onMembers).toHaveBeenCalledTimes(1);
  update(true, { universe, stars });
  expect(d3.zoomTransform(node)).toEqual(moved);
  fireEvent.click(screen.getByText('Fit Arclight'));
  expect(d3.zoomTransform(node)).toEqual(fitted);
  dispose();
  layers(0, 0, 0);
  expect(zoom.on('start.territories')).toBeUndefined();
});

test('a camera action before the snapshots arrive takes precedence over initial fit', () => {
  const { node, update, dispose } = renderMap(svg.cloneNode(true), null);
  fireEvent.click(screen.getByText('Full universe'));
  update(true, { universe, stars });
  expect(d3.zoomTransform(node).k).toBe(1);
  expect(node.querySelector('.atlas-frontier')).toBeTruthy();
  dispose();
});

test.each(['polygon', 'record'])('missing %s falls back to fitting valid rings', missing => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const copy = svg.cloneNode(true);
  if (missing === 'polygon') copy.querySelector('#sector-39').remove();
  const data = missing === 'record' ? stars.filter(s => s.SystemId !== arclight.SystemId) : stars;
  const { node, dispose } = renderMap(copy, { universe, stars: data });
  expect(node.querySelectorAll('.territories circle')).toHaveLength(missing === 'record' ? 53 : 54);
  expect(node.querySelector('.political-map, .atlas-replaced, .atlas-labels')).toBeNull();
  expect(screen.getByText('Arclight overlay incomplete')).toBeInTheDocument();
  expect(screen.getByText(/Special overlay incomplete.*frontier unavailable/)).toBeInTheDocument();
  expect(d3.select(node).selectAll('.special-map').size()).toBe(0);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
  expect(d3.zoomTransform(node).k).toBeGreaterThan(1);
  dispose();
});

test('the nine source sectors tile one frontier and contain exactly their assigned centres', () => {
  const { borders, members } = resolve();
  const { edges, sectors, frontier, ducal, sector } = borders;
  expect(Object.fromEntries(sectors.map(s => [s.sector, s.id]))).toEqual({
    AM: 'sector-39', YW: 'sector-42', OY: 'sector-45',
    SL: 'sector-40', EL: 'sector-43', DC: 'sector-44',
    UQ: 'sector-41', HM: 'sector-37', OF: 'sector-38'
  });
  const key = (a, b) => [String(a), String(b)].sort().join('|');
  const lines = { frontier: [frontier], ducal, sector };
  const counts = { frontier: 237, ducal: 29, sector: 40 };
  expect(frontier[0]).toEqual(frontier[frontier.length - 1]);
  expect(new Set(frontier.map(String)).size).toBe(237);
  expect(Math.abs(d3.polygonArea(frontier))).toBeCloseTo(d3.sum(sectors, s => d3.polygonArea(s.points)), 6);
  expect(new Set(edges.map(e => key(e.a, e.b))).size).toBe(edges.length);
  for (const [kind, paths] of Object.entries(lines)) {
    const segments = edges.filter(e => e.kind === kind);
    expect(segments).toHaveLength(counts[kind]);
    expect(segments.every(e => e.owners.length === (kind === 'frontier' ? 1 : 2))).toBe(true);
    const traced = paths.flatMap(line => line.slice(1).map((p, i) => key(line[i], p)));
    expect(traced.sort()).toEqual(segments.map(e => key(e.a, e.b)).sort());
  }
  for (const [pair, kind] of [['AM,YW', 'sector'], ['AM,UQ', 'ducal'], ['EL,SL', 'sector']]) {
    expect(edges.find(e => e.owners.map(o => o.sector).sort().join() === pair).kind).toBe(kind);
  }
  const centres = [...svg.querySelectorAll('rect[id]')].filter(n => n.id !== 'rect1');
  expect(centres).toHaveLength(universe.length);
  for (const rect of centres) {
    const value = name => +rect.getAttribute(name);
    const point = [value('x') + value('width') / 2, value('y') + value('height') / 2];
    const matches = sectors.filter(s => d3.polygonContains(s.points, point));
    const member = members.get(rect.id);
    expect(matches.map(s => s.sector)).toEqual(member ? [member.sector] : []);
  }
});

test('junctions are guarded, reversible in winding and idempotent on copies', () => {
  expect(parsePoints(' 1,-2 3,4  5,6 1,-2 ')).toEqual([[1,-2],[3,4],[5,6]]);
  for (const id of ['sector-38', 'sector-39', 'sector-40', 'sector-41']) {
    const source = parsePoints(svg.querySelector('#' + id).getAttribute('points'));
    const original = JSON.stringify(source);
    const corrected = repairJunction(id, source);
    expect(repairJunction(id, corrected)).toEqual(corrected);
    expect(repairJunction(id, source.slice().reverse())).toEqual(corrected);
    expect(JSON.stringify(source)).toBe(original);
    expect(() => repairJunction(id, [[0,0], [1,0], [1,1]])).toThrow(/junction/);
  }
  const triangle = { points: [[0,0], [1,0], [1,1]] };
  expect(() => classifyEdges([triangle, triangle])).toThrow(/ambiguous/);
  expect(() => classifyEdges([{ points: [[0,0], [2,2], [0,2], [3,0]] }])).toThrow(/crossing/);
});

test.each([null, '1,2 2,3 3,4', 'NaN,0 1,2 3,4', '1,0 1,0 2,3', '1,2 3'])(
  'absent or malformed polygon (%s) preserves all rings without drawing borders', points => {
    const copy = svg.cloneNode(true);
    const polygon = copy.querySelector('#sector-42');
    if (points === null) polygon.remove();
    else polygon.setAttribute('points', points);
    const { errors, members, borders } = resolve(universe, copy);
    expect(errors.join()).toMatch(/YW.*sector-42/);
    expect(members.size).toBe(54);
    expect(borders).toBeNull();
  }
);

test('disputed sector IDs and duplicate polygons cannot silently substitute geometry', () => {
  const rows = universe.map(s => s === arclight ? { ...s, SectorId: 'sector-40' } : s);
  expect(resolve(rows).errors.join()).toMatch(/AM-783.*SectorId/);
  const copy = svg.cloneNode(true);
  copy.appendChild(copy.querySelector('#sector-39').cloneNode());
  expect(resolve(universe, copy).errors.join()).toMatch(/sector-39.*2 matching/);
});

const metrics = { arclight: 70, devoid: 57, march: 89, realm: 106, compact: 64 };
const emptyMap = { boxes: [], lanes: [] };

test('the padded footprint cannot cross a concave boundary or jump lane', () => {
  const ring = [[0,0], [10,0], [10,10], [8,10], [8,3], [7,3], [7,10], [0,10]];
  const edges = ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] }));
  expect(containsCaption(bounds(5, 6, 4, 2), [ring], edges)).toBe(false);
  expect(containsCaption(bounds(3, 6, 2, 2), [ring], edges)).toBe(true);
  expect(crosses(bounds(3, 6, 2, 2), { a: [0, 6], b: [8, 6] })).toBe(true);
});

test('real duchies have deterministic placements, with alternatives for occupied space', () => {
  const geometry = labelRegions(resolve().borders);
  const view = { ...bounds(900, -50, 480, 300), scale: 1.2 };
  const layout = obstacles => placeLabels(geometry, view, obstacles, metrics, true);
  const labels = layout(emptyMap);
  expect(labels.map(d => d.text)).toEqual(['Arclight', 'Devoid', 'The March']);
  expect(labels.map(d => d.color)).toEqual(captions.map(c => c.duchy.color));
  expect(layout(emptyMap)).toEqual(labels);
  for (const [i, region] of geometry.regions.entries()) {
    expect(containsCaption(labels[i].box, region.polygons, region.boundary)).toBe(true);
  }
  const first = labels[0];
  const blocked = layout({ boxes: [first.box], lanes: [] });
  expect(blocked).not.toContainEqual(first);
  expect(blocked.some(d => d.key === 'arclight')).toBe(true);
  expect(layout({ boxes: [view], lanes: [] })).toEqual([]);
  expect(placeLabels(geometry, { ...view, scale: 3 }, emptyMap, metrics)).toEqual([]);
});

test('viewBox, camera, sidebar and available space govern the overview and callouts', () => {
  const geometry = labelRegions(resolve().borders);
  const box = { x: -1200, y: -1200, width: 2450, height: 2494 };
  const view = viewport(box, 1150, 720, d3.zoomIdentity);
  expect(view.scale).toBeCloseTo(720 / 2494);
  const overview = placeLabels(geometry, view, emptyMap, metrics, true);
  expect(overview).toHaveLength(1);
  expect(overview[0]).toMatchObject({ key: 'realm', mark: true });
  expect(placeLabels(geometry, view, emptyMap, metrics, false)[0]).toMatchObject({ key: 'realm', mark: false });
  const panned = viewport(box, 1150, 720, d3.zoomIdentity.translate(2000, 0));
  expect(placeLabels(geometry, panned, emptyMap, metrics)).toEqual([]);
  const narrow = viewport(box, 390, 660, d3.zoomIdentity.translate(-2500, 205).scale(2.8));
  const mobile = placeLabels(geometry, narrow, emptyMap, metrics);
  expect(mobile).toHaveLength(3);
  expect(mobile.every(d => d.direction && d.size >= 14)).toBe(true);
  const covered = viewport(box, 390, 660, d3.zoomIdentity.translate(-2500, 205).scale(2.8), 330);
  expect(placeLabels(geometry, covered, emptyMap, metrics)).toEqual([]);
});

test('labels work alone, preserve preferences and clean up frames, zoom and resize', () => {
  const previous = window.ResizeObserver;
  const disconnect = jest.fn();
  let resize;
  window.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  };
  const frames = new Map();
  const request = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => {
    frames.set(1, fn);
    return 1;
  });
  const cancel = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => frames.delete(id));
  const { node, zoom, update, dispose } = renderMap();
  const toggle = label => fireEvent.click(screen.getByLabelText(label));
  const check = enabled => {
    expect(node.querySelectorAll('.atlas-labels')).toHaveLength(enabled ? 1 : 0);
    expect(Boolean(zoom.on('zoom.atlasLabels'))).toBe(enabled);
  };
  try {
    const initial = d3.zoomTransform(node);
    check(true);
    expect(node.querySelectorAll('[data-caption]')).toHaveLength(4);
    toggle('Borders');
    toggle('Shading');
    check(true);
    expect(node.querySelector('.political-map')).toBeNull();
    resetGraphState(null, 'STANDARD');
    toggle('Labels');
    check(false);
    expect(node.querySelectorAll('.territories circle')).toHaveLength(54);
    update(false);
    update(true);
    check(false);
    toggle('Labels');
    toggle('Arclight territories');
    check(false);
    toggle('Arclight territories');
    check(true);
    update(false);
    check(false);
    update(true);
    check(true);
    expect(d3.zoomTransform(node)).toEqual(initial);
    request.mockClear();
    fireEvent.click(screen.getByText('Full universe'));
    resize();
    resize();
    expect(request).toHaveBeenCalledTimes(1);
    frames.get(1)();
    expect(node.querySelectorAll('[data-caption="realm"]')).toHaveLength(1);
    expect(node.querySelector('.atlas-labels image')).toBeNull();
    resize();
  } finally {
    dispose();
    window.ResizeObserver = previous;
    request.mockRestore();
    cancel.mockRestore();
  }
  check(false);
  expect(disconnect).toHaveBeenCalled();
  expect(frames.size).toBe(0);
});

describe('duchy navigation', () => {
  const original = global.fetch;
  const graph = { universeData: Object.fromEntries(universe.map(s => [s.SystemId, [s]])) };
  const main = resolve();
  const { members } = main;
  const special = resolveSpecial(mapIndex(universe, stars, svg), main);
  const focus = jest.fn();
  const select = jest.fn();
  const picker = { current: { focus: jest.fn() } };
  const systemId = code => universe.find(s => s.NaturalId === code).SystemId;
  const browse = (selectedSystem, isPathfindingEnabled = false, resolved = members, claims = special) => (
    <GraphContext.Provider value={graph}>
      <SelectionContext.Provider value={{ selectedSystem, isPathfindingEnabled, highlightSelectedSystem: select }}>
        <div className="sidebar-content">
          <DuchyBrowser special={claims} onFocus={focus} members={resolved} picker={picker} visible renderPlanets={() => <p>Planet cards</p>} />
        </div>
      </SelectionContext.Provider>
    </GraphContext.Provider>
  );
  const button = name => screen.getByRole('button', { name });
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({ status: 200, json: async () => sample });
    select.mockClear();
  });
  afterEach(() => { global.fetch = original; });

  test('each menu choice shows its exact sectors and members and Back restores focus', async () => {
    render(browse(null));
    expect(fetch).not.toHaveBeenCalled();
    for (const [key, duchy] of Object.entries(duchies)) {
      const name = new RegExp(duchy.name);
      fireEvent.click(button(name));
      expect(screen.getByRole('heading', { name })).toHaveFocus();
      const codes = Object.values(duchy.sectors).flat();
      expect(screen.getByText(codes.length + ' assigned systems')).toBeInTheDocument();
      for (const sector of Object.keys(duchy.sectors)) {
        fireEvent.click(screen.getByText('Sector ' + sector));
      }
      const choices = screen.getAllByRole('button', { name: /^[A-Z]{2}-\d{3}/ });
      expect(choices.map(b => b.textContent.slice(0, 6))).toEqual(codes);
      for (const code of codes) {
        const member = members.get(systemId(code));
        expect(member.duchyKey).toBe(key);
        expect(member.duchy).toBe(duchy);
      }
      const example = { march: 'OF-259 · Trinity', devoid: 'SL-006', arclight: 'AM-783 · Arclight' };
      expect(button(example[key])).toBeEnabled();
      await screen.findByText(key === 'march' ? 'Vacant' : key === 'devoid' ? 'Active' : 'No matching public entry.');
      fireEvent.click(button(/Back to All duchies/));
      expect(button(name)).toHaveFocus();
    }
    expect(select).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  test('Krupp and HY remain outside duchies and retain a way back from the menu', () => {
    for (const system of [systemId('OF-375'), universe.find(s => s.NaturalId.startsWith('HY-')).SystemId]) {
      const view = render(browse(system));
      expect(screen.queryByText('Explore duchy')).toBeNull();
      expect(Boolean(screen.queryByText('Explore Void'))).toBe(system !== systemId('OF-375'));
      fireEvent.click(button('All duchies'));
      fireEvent.click(button(/Back to/));
      expect(button('All duchies')).toHaveFocus();
      view.unmount();
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  test('only resolved choices can trigger selection', async () => {
    const partial = new Map(members);
    partial.delete(systemId('SL-027'));
    render(browse(systemId('SL-806'), false, partial));
    fireEvent.click(button('Explore duchy'));
    await screen.findByText('Active');
    expect(screen.getByText('14 assigned systems')).toHaveTextContent('13 available');
    fireEvent.click(screen.getByText('Sector SL'));
    expect(screen.getByText('SL-027 · Unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /SL-027/ })).toBeNull();
    fireEvent.click(button('SL-006'));
    expect(select).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledWith(systemId('SL-006'));
  });

  test('pan, zoom and route updates leave an open profile alone', async () => {
    const { node, zoom, dispose } = renderMap();
    const selected = systemId('SL-806');
    const view = render(browse(selected));
    fireEvent.click(button('Explore duchy'));
    await screen.findByText('Active');
    act(() => { d3.select(node).call(zoom.transform, d3.zoomIdentity.translate(30, 50).scale(3)); });
    resetGraphState(null, 'STANDARD');
    view.rerender(browse(selected, true));
    fireEvent.click(screen.getByText('Sector SL'));
    expect(button('SL-006')).toBeDisabled();
    fireEvent.click(button(/Back to SL-806/));
    expect(button('Explore duchy')).toHaveFocus();
    expect(screen.getByText('Planet cards')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(select).not.toHaveBeenCalled();
    dispose();
  });

  test('Void directory and HY-393 support focus, browsing and protected routes without College', () => {
    const view = render(browse(null));
    fireEvent.click(button(/The Void/));
    expect(screen.getByRole('heading', { name: 'The Void (HY)' })).toHaveFocus();
    expect(screen.getByText('De facto independent state')).toBeInTheDocument();
    expect(screen.getByText(/The Void governs its own affairs/)).toBeInTheDocument();
    expect(screen.queryByText('View claim')).toBeNull();
    fireEvent.click(screen.getByText('Arclight claim'));
    expect(screen.getByText(/The Grand Duchy of Arclight has asserted a claim to the Void/)).toBeVisible();
    fireEvent.click(button('Focus Void'));
    expect(focus).toHaveBeenCalledWith(special.entries.get('void'));
    fireEvent.click(button(/Back to All duchies/));
    expect(button(/The Void/)).toHaveFocus();
    view.unmount();
    const selected = systemId('HY-393');
    const { rerender } = render(browse(selected, true));
    expect(screen.getByText('Planet cards')).toBeInTheDocument();
    fireEvent.click(button('Explore Void'));
    expect(screen.getByText(/Turn off Pathfinding/)).toBeInTheDocument();
    for (const code of records[0].codes) expect(button(code)).toBeDisabled();
    fireEvent.click(button(/Back to HY-393/));
    expect(button('Explore Void')).toHaveFocus();
    expect(select).not.toHaveBeenCalled();
    rerender(browse(selected));
    fireEvent.click(button('Explore Void'));
    for (const code of records[0].codes) {
      fireEvent.click(button(code));
      expect(select).toHaveBeenLastCalledWith(systemId(code));
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  test('incomplete neighbour retains other choices but cannot focus', () => {
    const missing = resolveSpecial(mapIndex(universe, stars.filter(s => s.NaturalId !== 'HY-239'), svg), main);
    render(browse(systemId('HY-393'), false, members, missing));
    fireEvent.click(button('Explore Void'));
    expect(button('Focus Void')).toBeDisabled();
    expect(screen.getByText(/7 systems · 6 available/)).toBeInTheDocument();
    expect(screen.getByText('HY-239 · Unavailable')).toBeInTheDocument();
    expect(button('HY-393')).toBeEnabled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('special geography', () => {
  const main = resolve();
  const data = mapIndex(universe, stars, svg);
  const [neighbour] = records;
  const hy = universe.find(s => s.NaturalId === 'HY-393');
  const result = resolveSpecial(data, main);
  const { points } = result.entries.get('void');

  test('only the exact seven HY centres are inside the eight-sided source polygon', () => {
    expect(records).toHaveLength(1);
    expect(result.errors).toEqual([]);
    expect(neighbour).toMatchObject({
      id: 'void', sector: 'HY', sectorId: 'sector-110', polygonId: 'sector-sector-110',
      codes: ['HY-239', 'HY-393', 'HY-456', 'HY-608', 'HY-784', 'HY-865', 'HY-976']
    });
    expect(points).toHaveLength(8);
    expect(result.lookup.size).toBe(7);
    expect(main.members.size).toBe(54);
    const inside = [];
    d3.select(svg).selectAll('rect[id]:not(#rect1)').each(function() {
      const centre = ['x', 'y'].map((key, i) =>
        +this.getAttribute(key) + this.getAttribute(i ? 'height' : 'width') / 2);
      if (d3.polygonContains(points, centre)) inside.push(this.id);
    });
    for (const id of inside) {
      expect(main.members.has(id)).toBe(false);
      expect(result.lookup.get(id)).toBe(neighbour);
    }
    expect(inside.map(id => data.sources[0].ids.get(id)[0].NaturalId).sort()).toEqual(neighbour.codes);
  });

  test('rejects ambiguous, foreign, missing and inconsistent members locally', () => {
    for (const change of [
      { codes: [...neighbour.codes, 'HY-393'] }, { codes: [...neighbour.codes, 'SL-806'] },
      { codes: neighbour.codes.slice(1) }, { sectorId: 'sector-40' }, { polygonId: 'sector-110' }
    ]) {
      const bad = resolveSpecial(data, main, [{ ...neighbour, ...change }]);
      expect(bad.errors.length).toBeGreaterThan(0);
      expect(bad.entries.get('void').points).toBeNull();
    }
    expect(resolveSpecial(data, main, [neighbour, neighbour]).entries.size).toBe(0);
    for (const rows of [
      universe.filter(r => r !== hy), [...universe, hy],
      universe.map(r => r === hy ? { ...hy, SectorId: 'sector-40' } : r)
    ]) {
      const bad = resolveSpecial(mapIndex(rows, stars, svg), main);
      expect(bad.lookup.size).toBe(6);
      expect(bad.lookup.has(hy.SystemId)).toBe(false);
      expect(bad.entries.get('void').points).toBeNull();
    }
    for (const borders of [null, { frontier: main.borders.frontier.slice(1) }]) {
      expect(resolveSpecial(data, { ...main, borders }).entries.get('void').points).toBeNull();
    }
  });

  test.each(['missing', 'malformed', 'star', 'coordinate'])('%s HY geometry leaves Arclight intact', kind => {
    const copy = svg.cloneNode(true);
    const polygon = d3.select(copy).select('#sector-sector-110');
    const star = d3.select(copy).select('[id="' + hy.SystemId + '"]');
    if (kind === 'missing') polygon.remove();
    if (kind === 'malformed') polygon.attr('points', '0,0 10,10 0,10 5,0');
    if (kind === 'star') star.remove();
    if (kind === 'coordinate') star.attr('x', 'NaN');
    const original = resolve(universe, copy);
    expect(original.errors).toEqual([]);
    expect(original.borders.frontier).toEqual(main.borders.frontier);
    const bad = resolveSpecial(mapIndex(universe, stars, copy), original);
    expect(bad.entries.get('void').points).toBeNull();
    expect(bad.lookup.size).toBe(['star', 'coordinate'].includes(kind) ? 6 : 7);
  });

  test('the neighbour resolves independently of any territorial claim', () => {
    for (const claim of [undefined, { name: 'Incomplete' }]) {
      const local = resolveSpecial(data, main, [{ ...neighbour, claim }]);
      expect(local.entries.get('void').claim).toBeNull();
      expect(local.entries.get('void').points).toEqual(points);
      expect(local.lookup.size).toBe(7);
    }
  });

  test('future classifications require explicit facts and distinct line and hatch styles', () => {
    const fixture = { ...neighbour, id: 'example', name: 'Fixture', status: 'Test', claim: undefined, polity: undefined };
    expect(resolveSpecial(data, main, [fixture]).errors).toEqual([]);
    for (const change of [{ polity: ' ' }, { polity: null }, { status: undefined }]) {
      expect(resolveSpecial(data, main, [{ ...fixture, ...change }]).entries.size).toBe(0);
    }
    for (const classification of ['unknown', 'claim', 'dependency', 'special']) {
      expect(resolveSpecial(data, main, [{ ...fixture, classification }]).entries.size).toBe(0);
    }
    for (const change of [
      { classification: 'dependency', authority: 'Example', relationship: 'Test relationship' },
      { classification: 'special', label: 'Test designation' }
    ]) expect(resolveSpecial(data, main, [{ ...fixture, ...change }]).errors).toEqual([]);
    expect(new Set(Object.values(symbols).map(s => s.dash)).size).toBe(4);
    expect(new Set(Object.values(symbols).map(s => s.angle)).size).toBe(4);
  });

  test('the same even-odd clip protects SL, UQ and EL across switches and remounts', () => {
    const { node, update, dispose, zoom } = renderMap();
    const map = d3.select(node);
    const toggle = label => fireEvent.click(screen.getByLabelText(label));
    const count = selector => map.selectAll(selector).size();
    const frontier = map.select('.atlas-frontier').attr('d');
    const check = () => {
      expect(count('.special-map')).toBe(1);
      expect(count('.special-map clipPath')).toBe(1);
      expect(count('.special-map [id]:is(path,rect)')).toBe(0);
      expect(map.select('.special-map').attr('pointer-events')).toBe('none');
      const clip = map.select('.special-map clipPath');
      expect(map.select('.special-map > path').attr('clip-path')).toBe('url(#' + clip.attr('id') + ')');
      expect(clip.select('path').attr('clip-rule')).toBe('evenodd');
      expect(clip.select('path').attr('d').endsWith(frontier)).toBe(true);
      for (const [sector, point] of [['SL', [995.5, -149.5]], ['UQ', [994.75, -114.25]], ['EL', [1044.75, -197]]]) {
        expect(d3.polygonContains(points, point)).toBe(true);
        expect(d3.polygonContains(main.borders.sectors.find(s => s.sector === sector).points, point)).toBe(true);
        expect(d3.polygonContains(main.borders.frontier, point)).toBe(true);
      }
    };
    expect(screen.getByLabelText('Neighbours')).toBeChecked();
    expect(screen.getByLabelText('Arclight claim')).not.toBeChecked();
    expect(count('.atlas-neighbour')).toBe(1);
    expect(count('.atlas-claim, .special-map pattern')).toBe(0);
    expect(map.select('[data-caption="void"]').text()).toBe('The Void · HY');
    toggle('Arclight claim');
    expect(count('.atlas-claim')).toBe(1);
    expect(map.select('.atlas-claim').attr('clip-path')).toBe(map.select('.atlas-neighbour').attr('clip-path'));
    expect(map.select('.atlas-claim').attr('d')).toBe(map.select('.atlas-neighbour').attr('d'));
    check();
    const listener = 'zoom.' + map.select('.special-map pattern').attr('id').replace('-hatch', '');
    expect(zoom.on(listener)).toBeDefined();
    resetGraphState(null, 'STANDARD');
    toggle('Shading');
    check();
    expect(count('.special-map pattern')).toBe(0);
    expect(zoom.on(listener)).toBeUndefined();
    toggle('Borders');
    expect(count('.special-map')).toBe(0);
    expect(count('[data-caption="void"]')).toBe(1);
    toggle('Shading');
    check();
    expect(map.select('.special-map > path').attr('stroke')).toBeNull();
    toggle('Neighbours');
    expect(count('.atlas-neighbour')).toBe(0);
    expect(count('.atlas-claim')).toBe(1);
    toggle('Arclight claim');
    expect(count('.special-map, [data-caption="void"]')).toBe(0);
    update(false);
    update(true);
    expect(count('.special-map')).toBe(0);
    toggle('Neighbours');
    toggle('Arclight claim');
    toggle('Borders');
    for (let i = 0; i < 2; i++) {
      check();
      update(false);
      expect(count('.special-map, pattern, clipPath')).toBe(0);
      update(true);
    }
    check();
    dispose();
    expect(count('.special-map, pattern, clipPath')).toBe(0);
  });
});
