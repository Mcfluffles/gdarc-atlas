import { useEffect, useRef } from 'react';
import { select, zoomTransform } from 'd3';
import { condition } from '../utils/gateways';
import { fit } from './Territories';

const date = time => time ? new Date(time).toISOString().slice(0, 10) : 'Date unavailable';
const timestamp = value => new Date(/Z$|[+-]\d\d:\d\d$/.test(value) ? value : value + 'Z').toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
const named = (name, code) => name === code ? code : name + ' · ' + code;
const host = g => named(g.system.Name, g.system.NaturalId);
const locationName = g => g.planet ? named(g.planet.PlanetName, g.LocationNaturalId) : host(g);

export function NetworkTools({ network, failed, enabled, lines, toggle, toggleLines, browse }) {
  const c = network?.counts;
  return <>
    <label><input type="checkbox" checked={enabled} onChange={e => toggle(e.target.checked)} /> Gateway network</label>
    {enabled && (!c ? <span role="status">{failed ? 'Gateway network unavailable' : 'Loading Gateways…'}</span> : <>
      <button className="gateway-browse" onClick={browse}>Installations ({c.installations})</button>
      <label><input type="checkbox" checked={lines} onChange={e => toggleLines(e.target.checked)} /> Connections</label>
      <details className="network-key">
        <summary>Network key</summary>
        <div>
          <strong>FNAR · {date(network.entries[0].RetrievedAt)}</strong>
          <span>{c.installations} installations in {c.systems} systems · {c.directions} established directions · {c.pairs} pairs</span>
          <span>○ Established · ◌ Unlinked ({c.unlinked}) · △ Construction ({c.construction}) · ! Upkeep missing ({c.upkeep}) · ? Unconfirmed ({c.unconfirmed})</span>
          <span>Numbers count installations. Coral dashes flag a pair with a condition warning. Links do not guarantee transit.</span>
        </div>
      </details>
    </>)}
  </>;
}

function anchor(g, id) {
  const node = g.select('#' + CSS.escape(id)).node();
  if (!node) return null;
  const box = node.getBBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, radius: 42 };
}

export function focusSystems(map, ids) {
  if (!map) return;
  const members = ids.map(id => anchor(map.g, id)).filter(Boolean);
  if (members.length) fit(map, { members });
}

// Pick the less crowded side of the chord. Only ordinary stars are obstacles.
function curve(a, b, offset, stars) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const bend = .23 + offset * .14;
  function score(side) {
    let penalty = 0;
    for (const { x, y } of stars) {
      const t = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy);
      if (t <= 0 || t >= 1) continue;
      const displacement = 2 * t * (1 - t) * side;
      const separation = Math.hypot(x - a.x - t * dx + displacement * dy, y - a.y - t * dy - displacement * dx);
      penalty += Math.max(0, 19 - separation);
    }
    return penalty;
  }
  const side = score(bend) < score(-bend) ? bend : -bend;
  const cx = (a.x + b.x) / 2 - dy * side, cy = (a.y + b.y) / 2 + dx * side;
  return 'M' + a.x + ',' + a.y + ' Q' + cx + ',' + cy + ' ' + b.x + ',' + b.y;
}

export function NetworkLayer({ mapRef, mapRenderKey, network, selected, lines, open, route, markers = true }) {
  useEffect(() => {
    if (!mapRenderKey || !mapRef.current) return;
    const { svg, g, zoom } = mapRef.current;
    const arcs = g.insert('g', 'rect[id]:not(#rect1)').attr('class', 'observed-arcs');
    const layer = g.append('g').attr('class', 'observed-network');
    const points = new Map([...network.bySystem.keys()].map(id => [id, anchor(g, id)]));
    const stars = g.selectAll('rect[id]:not(#rect1)').nodes().map(node => {
      const box = node.getBBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    const chosen = selected?.status === 'Established' ? selected : null;
    const traversals = new Map(route?.legs.filter(leg => leg.pair).map(leg => [leg.pair, leg]));
    for (const pair of network.pairs) {
      const leg = traversals.get(pair);
      if (!lines && !leg) continue;
      const a = points.get(pair.sourceSysId), b = points.get(pair.targetSysId);
      if (!a || !b || a === b) continue;
      const arc = arcs.append('path').attr('class', 'network-arc').classed('route-arc', !!leg)
        .classed('warning', pair.warning).classed('chosen', pair.links.includes(chosen))
        .classed('dim', !leg && (!!route || (!!chosen && !pair.links.includes(chosen))))
        .attr('d', curve(a, b, pair.offset, stars));
      if (leg) {
        const path = arc.node();
        const middle = path.getTotalLength() / 2;
        const point = path.getPointAtLength(middle);
        const ahead = path.getPointAtLength(middle + (leg.from === pair.sourceSysId ? 1 : -1));
        const angle = Math.atan2(ahead.y - point.y, ahead.x - point.x) * 180 / Math.PI;
        layer.append('g')
          .attr('transform', 'translate(' + point.x + ',' + point.y + ') rotate(' + angle + ')')
          .append('path').attr('class', 'route-arrow').attr('d', 'M-6,-7 L4,0 L-6,7');
      }
    }
    const rings = [];
    for (const [id, entries] of markers ? network.bySystem : []) {
      const point = points.get(id);
      if (!point) continue;
      const linked = entries.some(g => g.status === 'Established');
      const badge = [
        entries.length > 1 && entries.length,
        entries.some(g => g.OperationalState === 'UPKEEP_MISSING') && '!',
        entries.some(g => g.OperationalState === 'UNDER_CONSTRUCTION') && '△',
        entries.some(g => g.status === 'Unconfirmed') && '?'
      ].filter(Boolean).join('');
      const marker = layer.append('g').attr('transform', 'translate(' + point.x + ',' + point.y + ')')
        .datum(entries[0]).attr('class', 'network-marker').classed('unlinked', !linked)
        .classed('chosen', entries.includes(selected) || entries.some(g => g.GatewayId === chosen?.OutgoingLink))
        .on('click', event => { event.stopPropagation(); open(entries[0]); });
      marker.append('title').text(host(entries[0]) + ' · ' + entries.map(e => e.NaturalId).join(', '));
      marker.append('circle').attr('class', 'network-ring');
      marker.append('circle').attr('class', 'network-hit');
      if (badge) marker.append('text').text(badge);
      rings.push(marker);
    }
    // Touch browsers can retarget a narrow SVG stroke to a nearby lane.
    // Resolve the actual hit before zoom handles the gesture. Leave drags and pinches alone.
    let tap;
    if (markers) svg.on('touchstart.network', event => {
      tap = null;
      if (event.touches.length !== 1) return;
      const { clientX: x, clientY: y } = event.touches[0];
      const marker = document.elementFromPoint(x, y)?.closest('.network-marker');
      if (marker) tap = { x, y, marker };
    }, true).on('touchmove.network', event => {
      const touch = event.touches[0];
      if (tap && Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) > 6) tap = null;
    }, true).on('touchend.network', event => {
      if (!tap) return;
      event.preventDefault();
      open(select(tap.marker).datum());
      tap = null;
    }, { capture: true, passive: false }).on('touchcancel.network', () => { tap = null; }, true);

    let lastScale;
    function resize() {
      const node = svg.node(), box = node.viewBox.baseVal;
      const scale = Math.min(node.clientWidth / box.width, node.clientHeight / box.height) * zoomTransform(node).k;
      if (!(scale > 0) || scale === lastScale) return;
      lastScale = scale;
      layer.selectAll('.route-arrow').attr('transform', 'scale(' + 1 / scale + ')');
      const radius = Math.max(7 / scale, 12 + 4 / scale);
      for (const marker of rings) {
        marker.selectAll('circle').attr('r', radius);
        marker.select('text').attr('x', radius * .72).attr('y', -radius * .68).attr('font-size', 11 / scale);
      }
    }
    resize();
    zoom.on('zoom.network', resize);
    const observer = new ResizeObserver(resize);
    observer.observe(svg.node());
    return () => { observer.disconnect(); svg.on('.network', null); arcs.remove(); zoom.on('zoom.network', null); layer.remove(); };
  }, [mapRef, mapRenderKey, network, selected, lines, open, route, markers]);
  return null;
}

const readings = [
  ['JumpsPerDay', 'Jumps per day'], ['MaxShipVolume', 'Max ship volume', 'm³'], ['LinkingRadius', 'Linking radius', 'pc'],
  ['CapacityUpgrades', 'Capacity upgrades'], ['VolumeUpgrades', 'Volume upgrades'], ['DistanceUpgrades', 'Distance upgrades'],
  ['UpgradeStatus', 'Upgrade status'], ['UpgradeCurrentCapacity', 'Current capacity'], ['UpgradeTargetCapacity', 'Target capacity'],
  ['UpgradeCurrentVolume', 'Current volume'], ['UpgradeTargetVolume', 'Target volume'],
  ['UpgradeCurrentDistance', 'Current distance'], ['UpgradeTargetDistance', 'Target distance']
];
const times = [['Timestamp', 'Observed'], ['RetrievedAt', 'Retrieved'], ['Established', 'Built'],
  ['LinkEstablished', 'Linked'], ['UpgradeCreated', 'Upgrade created']];

function Facility({ entry, network, open, focus }) {
  const target = network.byId.get(entry.OutgoingLink);
  const confirmed = entry.status === 'Established';
  return <>
    <h3>{entry.Name}</h3>
    <p>{locationName(entry)}</p>
    <strong className={entry.OperationalState !== 'OPERATIONAL' ? 'gw-warning' : ''}>{condition(entry.OperationalState)}</strong>
    <div className="link-evidence">
      {entry.status === 'Unlinked' ? <>FNAR reported no link · {date(entry.Timestamp)}</> :
        <strong>{confirmed ? 'Established pair' : 'Unconfirmed'} · {entry.LinkStatus || 'Unknown'}</strong>}
      {entry.issues.map((issue, i) => <div key={i}>{issue}</div>)}
      {target && target !== entry && <>
        <p>Outgoing → {target.NaturalId}<br />{locationName(target)}<br />{condition(target.OperationalState)}{target.system === entry.system && ' · Same system'}</p>
        <button onClick={() => open(target)}>{confirmed ? 'Inspect partner' : 'Inspect reported target'}</button>
      </>}
      <button onClick={() => focus(confirmed ? [entry, target] : [entry])}>{confirmed ? 'Show pair on map' : 'Show host on map'}</button>
    </div>
    <dl>
      <dt>Installation ID</dt><dd>{entry.GatewayId}</dd>
      <dt>Outgoing ID</dt><dd>{entry.OutgoingLink ?? 'None reported'}</dd>
      <dt>Incoming</dt><dd>{entry.IncomingLinks?.map(id => network.byId.get(id)?.NaturalId || id).join(', ') ?? 'Not supplied'}
        {entry.IncomingLinks?.length === 0 && 'None reported'}</dd>
      {times.map(([key, label]) => entry[key] && <div key={key}><dt>{label}</dt><dd>{timestamp(entry[key])}</dd></div>)}
    </dl>
    <details><summary>Technical limits &amp; upgrades</summary>
      <dl>{readings.map(([key, label, unit]) => entry[key] != null &&
        <div key={key}><dt>{label}</dt><dd>{entry[key]} {unit}</dd></div>)}</dl>
    </details>
  </>;
}

export function GatewayInspector({ network, selected, open, query, setQuery, close, focus }) {
  const title = useRef(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    const pane = title.current?.closest('.sidebar-content');
    if (pane) pane.scrollTop = 0;
  }, [selected]);
  const rows = selected ? network.bySystem.get(selected.system.SystemId) : network.entries.filter(g =>
    [g.Name, g.NaturalId, g.GatewayId, host(g), locationName(g)].some(value => value.toLowerCase().includes(query.trim().toLowerCase())));
  const back = () => selected ? open(null) : close();
  return <section className="gateway-inspector" aria-label="Gateway installations" onKeyDown={e => {
    if (e.key === 'Escape') { e.preventDefault(); back(); }
  }}>
    <button onClick={back}>← {selected ? 'All installations' : 'System details'}</button>
    <h2 tabIndex={-1} ref={title}>{selected ? host(selected) : 'Gateway network'}</h2>
    {!selected && <input type="search" aria-label="Find a Gateway" placeholder="Name, code, planet or system" value={query}
      onChange={e => setQuery(e.target.value)} />}
    <p>{rows.length} {rows.length === 1 ? 'installation' : 'installations'} · FNAR {date(network.entries[0].RetrievedAt)}</p>
    {rows.map(g => <button className="installation" key={g.GatewayId} aria-pressed={g === selected} onClick={() => open(g)}>
      <strong>{g.NaturalId}</strong> · {selected ? g.LocationNaturalId : locationName(g)}
      <span>{g.Name}</span>
      <small>{g.status} · {condition(g.OperationalState)}</small>
    </button>)}
    {selected && <Facility entry={selected} network={network} open={open} focus={focus} />}
  </section>;
}
