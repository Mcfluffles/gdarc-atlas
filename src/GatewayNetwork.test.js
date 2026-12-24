import { useSnapshots } from './contexts/useSnapshots';
import * as d3 from 'd3';
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { GatewayInspector, NetworkLayer, NetworkTools } from './components/GatewayNetwork';
import { gatewayNetwork } from './utils/gateways';
import { GraphContext } from './contexts/GraphContext';
import { MapModeProvider, useMapMode, MAP_MODES } from './contexts/MapModeContext';
import fixture from '../tests/atlas-data/prelink.json';

jest.mock('d3', () => require('../node_modules/d3/dist/d3.min.js'));

const systems = ['UV-351', 'HM-301', 'KW-688'].map(code => ({ NaturalId: code, SystemId: code, Name: code }));
const planets = ['UV-351a', 'HM-301b', 'KW-688c'].map((code, i) => ({
  PlanetNaturalId: code, SystemId: systems[i].SystemId, PlanetName: ['Katoa', 'Cadia', 'Etherwind'][i]
}));
const graph = {
  universeData: Object.fromEntries(systems.map(s => [s.SystemId, [s]])),
  planetData: Object.fromEntries(planets.map(p => [p.SystemId, [p]]))
};
const click = name => fireEvent.click(screen.getByRole('button', { name }));

test('synthetic activation navigates both ways, renders literal labels and retains zero limits', () => {
  const rows = fixture.map(g => ({ ...g }));
  const a = rows[2], b = rows[4];
  for (const [end, other] of [[a, b], [b, a]]) {
    Object.assign(end, { LinkStatus: 'ESTABLISHED', OutgoingLink: other.GatewayId, IncomingLinks: [other.GatewayId] });
  }
  a.Name = '<img src=x>';
  a.JumpsPerDay = 0;
  const network = gatewayNetwork(rows, systems, planets);
  function Drawer() {
    const [selected, open] = useState(null);
    const [query, setQuery] = useState('');
    return <GatewayInspector network={network} selected={selected} open={open} query={query} setQuery={setQuery} />;
  }
  const { container } = render(<Drawer />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'katoa' } });
  click(/GTW-ZIM-253/);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('<img src=x>');
  expect(screen.getByText('Jumps per day').nextSibling).toHaveTextContent('0');
  click('Inspect partner');
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('HM-301');
  expect(screen.getByText(/Unlinked · Under construction/)).toBeInTheDocument();
  click('Inspect partner');
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('UV-351');
  fireEvent.keyDown(document.activeElement, { key: 'Escape' });
  expect(screen.getByRole('searchbox')).toHaveValue('katoa');
});

function Controls() {
  const { network, networkFailed, activeMode, toggleMode, clearAllGateways } = useMapMode();
  const [enabled, toggle] = useState(false);
  const [lines, toggleLines] = useState(true);
  return <>
    <button onClick={toggleMode}>Plan</button>
    <button onClick={clearAllGateways}>Clear</button>
    {activeMode === MAP_MODES.STANDARD && <NetworkTools {...{ network, failed: networkFailed, enabled, toggle, lines, toggleLines }} />}
  </>;
}

function NetworkHarness() {
  const snapshots = useSnapshots(systems, planets, null);
  return <GraphContext.Provider value={{ ...graph, ...snapshots }}><MapModeProvider><Controls /></MapModeProvider></GraphContext.Provider>;
}
const saved = global.fetch;
afterEach(() => { global.fetch = saved; });

test.each([true, false])('network toggle, planning restoration and optional fetch success=%s', async ok => {
  global.fetch = jest.fn(async () => ({ ok, json: async () => fixture }));
  render(<NetworkHarness />);
  expect(screen.getByLabelText('Gateway network')).not.toBeChecked();
  fireEvent.click(screen.getByLabelText('Gateway network'));
  const label = ok ? 'Installations (5)' : 'Gateway network unavailable';
  await screen.findByText(label);
  if (ok) fireEvent.click(screen.getByLabelText('Connections'));
  click('Plan');
  expect(screen.queryByText(label)).toBeNull();
  click('Clear');
  click('Plan');
  expect(screen.getByText(label)).toBeVisible();
  if (ok) expect(screen.getByLabelText('Connections')).not.toBeChecked();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('arcs follow partial activation and unlink, and a phone tap on the ring survives lane retargeting', () => {
  const original = { resize: window.ResizeObserver, css: global.CSS, hit: document.elementFromPoint };
  window.ResizeObserver = class { observe() {} disconnect() {} };
  global.CSS = { escape: require('css.escape') };
  const svg = d3.select(document.body).append('svg');
  const g = svg.append('g');
  const mapRef = { current: { svg, g, zoom: d3.zoom() } };
  Object.defineProperty(svg.node(), 'viewBox', { value: { baseVal: { width: 300, height: 300 } } });
  systems.forEach((s, i) => {
    const node = g.append('rect').attr('id', s.SystemId).node();
    node.getBBox = () => ({ x: i * 40, y: i * 80, width: 15, height: 15 });
  });
  const rows = fixture.map(row => ({ ...row }));
  const open = jest.fn();
  const view = () => <NetworkLayer mapRef={mapRef} mapRenderKey={1} network={gatewayNetwork(rows, systems, planets)}
    lines open={open} />;
  const count = () => g.selectAll('.network-arc').size();
  try {
    const { rerender, unmount } = render(view());
    expect(count()).toBe(1);
    const [a, b] = [rows[2], rows[4]];
    Object.assign(a, { LinkStatus: 'ESTABLISHED', OutgoingLink: b.GatewayId, IncomingLinks: [b.GatewayId] });
    rerender(view());
    expect(count()).toBe(1);
    Object.assign(b, { LinkStatus: 'ESTABLISHED', OutgoingLink: a.GatewayId, IncomingLinks: [a.GatewayId] });
    rerender(view());
    expect(count()).toBe(2);
    Object.assign(a, fixture[2]);
    Object.assign(b, fixture[4]);
    rerender(view());
    expect(count()).toBe(1);
    expect(g.selectAll('.network-marker').size()).toBe(3);
    document.elementFromPoint = () => g.select('.network-hit').node();
    const lane = g.append('path').node();
    fireEvent.touchStart(lane, { touches: [{ clientX: 2, clientY: 4 }] });
    fireEvent.touchEnd(lane);
    expect(open).toHaveBeenCalledTimes(1);
    unmount();
    expect(count()).toBe(0);
    expect(svg.on('touchstart.network')).toBeUndefined();
  } finally {
    svg.remove();
    window.ResizeObserver = original.resize;
    global.CSS = original.css;
    document.elementFromPoint = original.hit;
  }
});
