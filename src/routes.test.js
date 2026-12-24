import fs from 'fs';
import { useContext } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { gatewayNetwork } from './utils/gateways';
import { compareJumps, jumpGraph, shipVolume } from './utils/routes';
import { findShortestPath, highlightPath, resetGraphState } from './utils/graphUtils';
import { GraphContext } from './contexts/GraphContext';
import { SelectionProvider, SelectionContext } from './contexts/SelectionContext';
import { useMapMode } from './contexts/MapModeContext';
import { RouteComparison, useRoutes } from './components/RouteComparison';

jest.mock('d3', () => require('../node_modules/d3/dist/d3.min.js'));
jest.mock('./contexts/MapModeContext', () => ({ MAP_MODES: { STANDARD: 'standard' }, useMapMode: jest.fn() }));

const read = key => JSON.parse(fs.readFileSync('public/' + key + '.json', 'utf8'));
const graph = read('graph_data'), systems = read('prun_universe_data'), planets = read('planet_data');
const resolve = rows => gatewayNetwork(rows, systems, planets);
const network = resolve(read('gateways'));
const id = code => systems.find(s => s.NaturalId === code).SystemId;
const kato = id('UV-351'), ether = id('KW-688'), cadia = id('HM-301');
function compare(model, start, end) {
  const results = compareJumps(model, start, end, true);
  for (const route of [results.conventional, results.assisted].filter(Boolean)) {
    expect(route.systems).toEqual([start, ...route.legs.map(l => l.to)]);
    expect(route.systems.at(-1)).toBe(end);
    expect(route.ordinary + route.crossings).toBe(route.total);
    expect(route.total).toBe(route.legs.length);
    route.legs.forEach((leg, i) => {
      expect(leg.from).toBe(route.systems[i]);
      if (leg.pair) {
        expect(leg.board.system.SystemId).toBe(leg.from);
        expect(leg.arrive.system.SystemId).toBe(leg.to);
        expect(leg.board.OutgoingLink).toBe(leg.arrive.GatewayId);
      }
    });
  }
  return results;
}

test('08C condition gate and multiple transfers', () => {
  const model = jumpGraph(graph, network);
  expect(network.counts).toMatchObject({ installations: 55, pairs: 19, impairedPairs: 1 });
  expect(model.eligible).toBe(18);
  const warning = network.pairs.find(p => p.warning);
  expect(warning.links.map(g => g.NaturalId).sort()).toEqual(['GTW-LIV-547', 'GTW-SNT-626']);
  expect([...model.adjacency.values()].flat().some(l => l.pair === warning)).toBe(false);
  const result = compare(model, id('ZV-307'), id('BS-658'));
  expect(result.assisted.crossings).toBe(3);
  expect(result.savings).toBe(6);
});

test('reviewed Katoa crossing in either direction and inclusive limits', () => {
  const model = jumpGraph(graph, network, 6000);
  const { conventional, assisted, savings } = compare(model, kato, ether);
  expect(conventional.systems).toEqual(['UV-351','KW-020','KW-358','KW-602','KW-688'].map(id));
  expect(savings).toBe(3);
  const leg = assisted.legs[0];
  expect(leg).toMatchObject({ limit: 6000, board: { NaturalId: 'GTW-JIH-286', LocationNaturalId: 'UV-351a' },
    arrive: { NaturalId: 'GTW-NUY-463', LocationNaturalId: 'KW-688c' } });
  const reverse = compare(model, ether, kato).assisted.legs[0];
  expect(reverse.board).toBe(leg.arrive);
  expect(reverse.arrive).toBe(leg.board);
  expect(compare(jumpGraph(graph, network, 6001), kato, ether).savings).toBe(0);
});

test('fixture-only Cadia activation, impairment, conflicting evidence and unlink', () => {
  const rows = JSON.parse(fs.readFileSync('tests/atlas-data/prelink.json', 'utf8'));
  const get = code => rows.find(g => g.NaturalId === code);
  const a = get('GTW-ZIM-253'), b = get('GTW-CJE-088');
  const run = () => compare(jumpGraph(graph, resolve(rows)), kato, cadia);
  expect(run().conventional.total).toBe(6);
  expect(run().assisted.total).toBe(6);
  for (const [x,y] of [[a,b],[b,a]]) Object.assign(x, {
    OutgoingLink: y.GatewayId, IncomingLinks: [y.GatewayId], LinkStatus: 'ESTABLISHED'
  });
  expect(run().savings).toBe(5);
  expect(run().assisted.legs[0]).toMatchObject({ board: { LocationNaturalId: 'UV-351a', GatewayId: a.GatewayId },
    arrive: { LocationNaturalId: 'HM-301b', GatewayId: b.GatewayId } });
  expect(get('GTW-NRL-102').OperationalState).toBe('UNDER_CONSTRUCTION');
  expect(compare(jumpGraph(graph, resolve(rows)), kato, ether).savings).toBe(3);
  for (const state of ['UPKEEP_MISSING', 'UNDER_CONSTRUCTION', 'UNKNOWN']) {
    b.OperationalState = state;
    expect(run().savings).toBe(0);
  }
  b.OperationalState = 'OPERATIONAL';
  b.IncomingLinks = [];
  expect(run().savings).toBe(0);
  b.OutgoingLink = null;
  b.LinkStatus = 'UNLINKED';
  expect(run().savings).toBe(0);
});

const lane = (start, end, distance = 1) => ({ start, end, distance });
const tiny = { systems: { a:{}, b:{}, c:{}, d:{} }, edges: [lane('a','b'), lane('c','d')] };
const pairRows = (first, second, max) => [[first,second,'c'], [second,first,'b']].map(([GatewayId,OutgoingLink,LocationNaturalId]) => ({
  GatewayId, NaturalId: GatewayId, Name: GatewayId, OutgoingLink, LocationNaturalId,
  Timestamp:'2020-01-01', OperationalState:'OPERATIONAL', LinkStatus:'ESTABLISHED', MaxShipVolume:max
}));
const mockNetwork = rows => gatewayNetwork(rows, ['b','c'].map(SystemId => ({ SystemId, NaturalId:SystemId })), []);
test('parallel pairs with host order opposite facility order, missing limits and ordinary approaches', () => {
  const rows = [...pairRows('1','2',10), ...pairRows('3','4',50), ...pairRows('5','6',null)];
  rows[0].MaxShipVolume = 100;
  for (const list of [rows, [...rows].reverse()]) {
    const net = mockNetwork(list);
    const model = jumpGraph(tiny, net);
    expect(model.eligible).toBe(3);
    const result = compare(model,'a','d');
    expect(result.savings).toBeNull();
    expect(result.assisted.legs[1].board.GatewayId).toBe('2');
    const large = jumpGraph(tiny, net, 11);
    expect(large.eligible).toBe(1);
    expect(compare(large,'a','d').assisted.legs[1].pair.offset).toBe(1);
    expect(compare(jumpGraph(tiny,net,51),'a','d').assisted).toBeNull();
    expect(compare(model,'a','a').assisted.total).toBe(0);
    expect(compare(model,'a','missing').assisted).toBeNull();
  }
});

test('default minimizes distance, comparison minimizes jumps and prefers ordinary ties', () => {
  const net = mockNetwork(pairRows('1','2',10));
  const g = { ...tiny, edges:[...tiny.edges, lane('b','c'), lane('a','d',8)] };
  expect(findShortestPath(g,'a','d')).toEqual(['a','b','c','d']);
  expect(compare(jumpGraph(g,net),'a','d').conventional.total).toBe(1);
  expect(compare(jumpGraph(g,net),'b','c').assisted.crossings).toBe(0);
  const tied = [...tiny.edges, lane('a','d'), lane('d','c')];
  for (const edges of [tied, [...tied].reverse()]) {
    expect(compare(jumpGraph({...tiny, edges},net),'a','c').assisted.systems).toEqual(['a','d','c']);
  }
});
test('volume is finite and positive or explicitly unchecked', () => {
  expect(shipVolume('  ')).toBeNull();
  expect(shipVolume('0.2')).toBe(0.2);
  for (const v of ['0','-1','NaN','Infinity','1e309','0xff','1m']) expect(shipVolume(v)).toBeNaN();
});

test('lane highlighting handles both SVG ID conventions and leaves unrelated paths alone', () => {
  const svg = fs.readFileSync('public/PrUn_universe_map_normalized.svg','utf8');
  const ids = new Set(svg.match(/path-?[a-f0-9]{32}-[a-f0-9]{32}/g).map(s => s.replace('path-', 'path')));
  expect(graph.edges.filter(({start,end}) => !ids.has('path'+start+'-'+end) && !ids.has('path'+end+'-'+start))).toEqual([]);
  document.body.innerHTML = '<div id="map-container"><svg><path id="path-' + kato + '-' + ether +
    '"/><path id="political" stroke="red"/></svg></div>';
  const path = document.querySelector('path');
  highlightPath([], [{ from:kato, to:ether, pair:{} }]);
  expect(path).not.toHaveAttribute('stroke');
  highlightPath([], [{ from:ether, to:kato }]);
  expect(path).toHaveAttribute('stroke','#f7a600');
  resetGraphState(null,'standard');
  expect(path).not.toHaveAttribute('stroke','#f7a600');
  expect(document.getElementById('political')).toHaveAttribute('stroke','red');
  document.body.innerHTML = '';
});

function Harness() {
  const { comparing, dispatch, togglePathfinding, highlightSelectedSystem } = useContext(SelectionContext);
  const routes = useRoutes();
  return <>
    <button onClick={togglePathfinding}>Enable</button>
    <button onClick={() => highlightSelectedSystem(kato)}>Start</button>
    <button onClick={() => highlightSelectedSystem(ether)}>End</button>
    <button onClick={() => dispatch({type:'compare'})}>Compare</button>
    {comparing ? <RouteComparison routes={routes} /> : routes.distance?.systems.join(' ')}
  </>;
}
test('selection survives loading, failure, recovery, reversal and comparison toggle', () => {
  const universeData = Object.fromEntries(systems.filter(s => [kato,ether].includes(s.SystemId)).map(s => [s.SystemId,[s]]));
  const view = g => <GraphContext.Provider value={{graph:g,universeData}}><SelectionProvider><Harness /></SelectionProvider></GraphContext.Provider>;
  const mode = { activeMode: 'standard' };
  useMapMode.mockReturnValue(mode);
  const { rerender,container } = render(view({}));
  const click = name => fireEvent.click(screen.getByRole('button', { name }));
  ['Enable','Start','End','Compare'].forEach(click);
  expect(screen.getByText(/Loading ordinary/)).toBeVisible();
  rerender(view(graph));
  expect(screen.getByText(/Loading Gateway/)).toBeVisible();
  useMapMode.mockReturnValue({...mode,networkFailed:true});
  rerender(view(graph));
  expect(screen.getByText(/comparison unavailable/)).toBeVisible();
  expect(screen.getByText('4 jumps')).toBeVisible();
  useMapMode.mockReturnValue({...mode,network});
  rerender(view(graph));
  expect(screen.getByText('3 jumps saved')).toBeVisible();
  click(/Conventional/);
  expect(screen.getAllByText('Ordinary lane')).toHaveLength(4);
  click(/Gateways allowed/);
  click(/Reverse trip/);
  expect(screen.getByText(/Board · GTW-NUY-463/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Ship volume'), {target:{value:'-1'}});
  expect(screen.getByText('4 jumps')).toBeVisible();
  expect(screen.queryByText(/jumps saved/)).toBeNull();
  click('Compare');
  expect(container).toHaveTextContent(findShortestPath(graph,ether,kato).join(' '));
  click('Compare');
  click('Clear route');
  expect(screen.queryByRole('list')).toBeNull();
});

test('SL-806 to EL-179 retains the original distance path', () => {
  expect(findShortestPath(graph, id('SL-806'), id('EL-179')))
    .toEqual(['SL-806', 'SL-132', 'SL-542', 'SL-006', 'EL-952', 'EL-179'].map(id));
  expect(findShortestPath(tiny,'a','d')).toBeNull();
});

test('a reciprocal pair within one system or outside the graph is unusable', () => {
  const rows = pairRows('1','2',10);
  expect(jumpGraph({...tiny, systems:{b:{}}}, mockNetwork(rows)).eligible).toBe(0);
  rows[0].LocationNaturalId = 'b';
  const net = mockNetwork(rows);
  expect(net.pairs).toHaveLength(1);
  expect(jumpGraph(tiny, net).eligible).toBe(0);
});
