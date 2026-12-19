import fs from 'fs';
import { fireEvent, render, screen } from '@testing-library/react';
import * as d3 from 'd3';
import Territories from './components/Territories';
import { DataPointContext } from './contexts/DataPointContext';
import duchies from './territories.json';
import { resolveTerritories } from './utils/territories';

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

test('D3 camera and layer survive toggles, rerenders and mode changes', () => {
  const node = svg.cloneNode(true);
  Object.defineProperty(node, 'viewBox', { value: { baseVal: { x: -1200, y: -1200, width: 2450, height: 2494 } } });
  node.getBoundingClientRect = () => ({ width: 1100, height: 700 });
  const zoom = d3.zoom().extent([[0, 0], [1100, 700]]).scaleExtent([1, 20]);
  const mapRef = { current: { svg: d3.select(node).call(zoom), g: d3.select(node), zoom } };
  const onMembers = jest.fn();
  const ui = standard => (
    <DataPointContext.Provider value={{ records: { universe, stars } }}>
      <Territories {...{ mapRef, onMembers, standard }} mapRenderKey={1} onCamera={jest.fn()} />
    </DataPointContext.Provider>
  );
  const { rerender, unmount } = render(ui(true));
  const markers = () => node.querySelectorAll('.territories circle').length;
  const fitted = d3.zoomTransform(node);
  expect(fitted.k).toBeGreaterThan(1);
  expect(markers()).toBe(54);
  fireEvent.click(screen.getByText('Full universe'));
  fireEvent.click(screen.getByLabelText('Arclight territories'));
  expect(markers()).toBe(0);
  fireEvent.click(screen.getByLabelText('Arclight territories'));
  expect(markers()).toBe(54);
  rerender(ui(false));
  expect(markers()).toBe(0);
  rerender(ui(true));
  expect(node.querySelectorAll('.territories')).toHaveLength(1);
  expect(markers()).toBe(54);
  expect(d3.zoomTransform(node).k).toBe(1);
  fireEvent.click(screen.getByText('Fit Arclight'));
  expect(d3.zoomTransform(node)).toEqual(fitted);
  unmount();
  expect(markers()).toBe(0);
});
