import { useContext, useMemo, useEffect, useRef, useState } from 'react';
import { GraphContext } from '../contexts/GraphContext';
import { SelectionContext } from '../contexts/SelectionContext';
import { useMapMode, MAP_MODES } from '../contexts/MapModeContext';
import { compareJumps, jumpGraph, shipVolume } from '../utils/routes';
import { findShortestPath } from '../utils/graphUtils';
import { staleAfter } from '../utils/snapshot';

export function useRoutes() {
  const { graph, graphError } = useContext(GraphContext);
  const { network, networkFailed, activeMode } = useMapMode();
  const { comparing, pathfindingSelection, conventionalFirst, volume } = useContext(SelectionContext);
  const [start, end] = pathfindingSelection;
  const standard = activeMode === MAP_MODES.STANDARD;
  const ready = !!graph?.systems;
  const size = shipVolume(volume);
  const invalid = Number.isNaN(size);
  const model = useMemo(() => standard && ready && comparing ? jumpGraph(graph, network, size) : null,
    [standard, ready, comparing, graph, network, size]);
  const available = comparing && !!network && !invalid;
  const results = useMemo(() => {
    if (!standard || !start || !end || !ready) return {};
    if (model) return compareJumps(model, start, end, available);
    const systems = findShortestPath(graph, start, end);
    return { distance: systems && { systems, legs: systems.slice(1).map((to, i) => ({ from: systems[i], to })) } };
  }, [standard, start, end, ready, model, available, graph]);
  const { conventional, assisted, distance } = results;
  const preferCrossing = assisted?.crossings && (!conventional || !conventionalFirst);
  const selected = comparing ? (preferCrossing ? assisted : conventional) : distance;
  const problem = graphError ? 'Ordinary graph unavailable' : !ready ? 'Loading ordinary lanes…'
    : comparing && networkFailed ? 'Gateway comparison unavailable'
    : comparing && !network ? 'Loading Gateway network…' : null;
  return { ...results, selected, problem, ready, invalid, size, eligible: model?.eligible };
}

const systemName = system => system.Name === system.NaturalId ? system.Name : system.Name + ' · ' + system.NaturalId;
const day = value => value?.slice(0, 10) || 'date unknown';

function End({ label, site }) {
  const old = Date.now() - Date.parse(site.Timestamp) > staleAfter;
  return <div className="route-site">
    <b>{label} · {site.NaturalId}</b>
    <span>{site.planet && site.planet.PlanetName !== site.LocationNaturalId && site.planet.PlanetName + ' · '}{site.LocationNaturalId}</span>
    <small>Observed {day(site.Timestamp)}{old && ' · Stale'}</small>
  </div>;
}

function Totals({ route, title }) {
  return <><span>{title}</span><strong>{route.total} {route.total === 1 ? 'jump' : 'jumps'}</strong>
    <small>{route.ordinary} ordinary · {route.crossings} {route.crossings === 1 ? 'crossing' : 'crossings'}</small></>;
}

export function RouteComparison({ routes, focus }) {
  const { universeData, snapshots } = useContext(GraphContext);
  const status = snapshots?.status.gateways;
  const { network } = useMapMode();
  const { pathfindingSelection: endpoints, volume, dispatch } = useContext(SelectionContext);
  const { selected, conventional, assisted, savings, invalid, size, problem, ready, eligible } = routes;
  const previous = useRef();
  const [changed,setChanged] = useState(false);
  useEffect(() => {
    const legs = assisted?.legs.map(l => l.board?.GatewayId || l.from).join(',');
    const last = previous.current;
    if (last?.endpoints !== endpoints || last.size !== size) setChanged(false);
    else if (last.network !== network && last.legs !== legs) setChanged(true);
    previous.current = { endpoints, size, network, legs };
  }, [assisted, endpoints, size, network]);
  const distinct = assisted?.crossings > 0;
  const systems = useMemo(() => Object.values(universeData).map(([s]) => s)
    .sort((a, b) => a.NaturalId.localeCompare(b.NaturalId)), [universeData]);
  const name = id => universeData[id] ? systemName(universeData[id][0]) : id;
  const complete = endpoints.length === 2;
  return <section className="route-panel" aria-label="Route comparison">
    <h2>Compare routes</h2>
    <p>Fewest jumps, then fewest crossings. One jump per lane or Gateway. Transfers within a system don’t count.</p>
    {['Origin', 'Destination'].map((label, index) =>
      <label key={label}>{label}
        <select value={endpoints[index] || ''} disabled={index === 1 && !endpoints[0]}
          onChange={e => dispatch({ type: 'replace', index, id: e.target.value })}>
          <option value="" disabled>Choose a system</option>
          {systems.map(s => <option key={s.SystemId} value={s.SystemId}>{s.NaturalId}{s.Name !== s.NaturalId && ' · ' + s.Name}</option>)}
        </select>
      </label>)}
    <div className="route-actions">
      <button disabled={!complete} onClick={() => dispatch({ type: 'reverse' })}><span aria-hidden="true">⇄ </span>Reverse trip</button>
      <button disabled={!endpoints.length} onClick={() => dispatch({ type: 'clear' })}>Clear route</button>
    </div>
    <label>Ship volume
      <input inputMode="decimal" aria-invalid={invalid} aria-describedby="fit-note" placeholder="Optional · m³"
        value={volume} onChange={e => dispatch({ type: 'volume', value: e.target.value })} />
    </label>
    <p id="fit-note">{invalid ? 'Enter a finite, positive volume in m³.' :
      size === null ? 'Ship fit unchecked.' : 'Conservative fit · both ends must report a limit ≥ your volume.'}</p>
    <div aria-live="polite">
      {changed && <p>Gateway availability changed. Route recalculated.</p>}
      {status && (status.stale || status.source === 'Last good') &&
        <p>Using {status.stale ? 'stale' : 'last good'} Gateway data. Verify crossings in game.</p>}
      {problem && <p>{problem}</p>}
      {complete && ready && !conventional && <p>No conventional route.</p>}
      {complete && ready && !assisted && !invalid && network && <p>No reachable route with Gateways allowed.</p>}
      {savings !== null && savings !== undefined && <h3>{savings ? savings + (savings === 1 ? ' jump saved' : ' jumps saved') : 'No jump savings'}</h3>}
    </div>
    {distinct && conventional ? <div className="route-choices">
      {[conventional, assisted].map((route, i) => <button key={i} aria-pressed={route === selected}
        onClick={() => dispatch({ type: 'itinerary', value: i === 0 })}>
        <Totals route={route} title={i ? 'Gateways allowed' : 'Conventional'} />
      </button>)}
    </div> : selected && <div className="route-total"><Totals route={selected}
      title={distinct ? 'Gateways allowed' : assisted ? 'Both options · conventional' : 'Conventional'} /></div>}
    {selected && <>
      <button className="fit-route" onClick={() => focus(selected.systems)}>Show route on map</button>
      <ol className="itinerary" aria-label="Selected itinerary">
        <li>{name(selected.systems[0])}</li>
        {selected.legs.map((leg, i) => <li key={i}>
          {leg.pair ? <div className="route-crossing">
            <strong>Gateway crossing</strong>
            <End label="Board" site={leg.board} />
            <End label="Arrive" site={leg.arrive} />
            <small>{leg.limit === null ? 'Volume limit unknown' : 'Limit · ' + leg.limit + ' m³'}</small>
          </div> : <small>Ordinary lane</small>}
          {name(leg.to)}
        </li>)}
      </ol>
    </>}
    <p>{network && <>FNAR snapshot · {day(network.entries[0]?.RetrievedAt)}{!invalid && ready && ' · ' + eligible + ' eligible pairs'}. </>}
      Verify availability in game.</p>
  </section>;
}
