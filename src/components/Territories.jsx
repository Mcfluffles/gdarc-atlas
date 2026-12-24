import { useEffect, useRef, useState } from 'react';
import AtlasLabels from './AtlasLabels';
import PoliticalMap from './PoliticalMap';
import { zoomIdentity } from 'd3';
import duchies from '../territories.json';
import SpecialMap, { symbols } from './SpecialMap';
import { claimLabel, legend, resolveSpecial } from '../utils/specialTerritories';
import { mapIndex, resolveDuchies } from '../utils/territories';
import { useDataPoints } from '../contexts/DataPointContext';

export function fit({ svg, zoom }, { members, borders, points: outline }) {
  const node = svg.node();
  const box = node.viewBox.baseVal;
  const { width, height } = node.getBoundingClientRect();
  // Default SVG xMidYMid meet leaves extra visible space along one axis.
  const unit = Math.min(width / box.width, height / box.height);
  const points = outline ? outline.map(([x, y]) => ({ x, y, radius: 0 })) : Array.from(members.values());
  if (borders) {
    for (const [x, y] of borders.frontier) points.push({ x, y, radius: 0 });
  }
  const left = Math.min(...points.map(p => p.x - p.radius));
  const right = Math.max(...points.map(p => p.x + p.radius));
  const top = Math.min(...points.map(p => p.y - p.radius));
  const bottom = Math.max(...points.map(p => p.y + p.radius));
  const [min, max] = zoom.scaleExtent();
  const k = Math.max(min, Math.min(max,
    (width - 80) / unit / (right - left),
    (height - 64) / unit / (bottom - top)
  ));
  svg.call(zoom.transform, zoomIdentity
    .translate(box.x + box.width / 2, box.y + box.height / 2)
    .scale(k).translate(-(left + right) / 2, -(top + bottom) / 2));
}

export default function Territories({ shield, mapRef, mapRenderKey, standard, onMembers, onSpecial, onCamera, children }) {
  const { records, error } = useDataPoints();
  const [enabled, setEnabled] = useState(true);
  const [borders, setBorders] = useState(true);
  const [shading, setShading] = useState(true);
  const [labels, setLabels] = useState(true);
  const [showClaim, setShowClaim] = useState(false);
  const [showSpecial, setShowSpecial] = useState(true);
  const [result, setResult] = useState(null);
  const [detail, setDetail] = useState(false);
  const [captions, setCaptions] = useState(false);
  const cameraUsed = useRef(false);
  const visible = standard && enabled;

  useEffect(() => {
    if (!mapRenderKey) return;
    const { zoom } = mapRef.current;
    zoom.on('start.territories', event => {
      if (event.sourceEvent) cameraUsed.current = true;
    });
    return () => { zoom.on('start.territories', null); };
  }, [mapRef, mapRenderKey]);

  useEffect(() => {
    if (!mapRenderKey || !records) return;
    const map = mapRef.current;
    const { universe, stars } = records;
    const data = mapIndex(universe, stars, map.g.node());
    const resolved = resolveDuchies(data);
    resolved.special = resolveSpecial(data, resolved);
    onSpecial?.(resolved.special);
    setResult(resolved);
    onMembers(resolved.members);
    if (resolved.errors.length) console.warn('Incomplete Arclight territories', resolved.errors);
    if (!cameraUsed.current && resolved.members.size) {
      fit(map, resolved);
      cameraUsed.current = true;
    }
  }, [mapRef, mapRenderKey, records, onMembers, onSpecial]);

  useEffect(() => {
    if (!visible || !result) return;
    const { g } = mapRef.current;
    const layer = g.insert('g', '.system-name-label')
      .attr('class', 'territories').attr('pointer-events', 'none').attr('aria-hidden', true);
    layer.selectAll('circle').data(Array.from(result.members.values())).join('circle')
      .attr('cx', d => d.x).attr('cy', d => d.y).attr('r', d => d.radius)
      .attr('fill', 'none').attr('stroke', d => d.duchy.color)
      .attr('stroke-width', 2.5).attr('vector-effect', 'non-scaling-stroke');
    return () => { layer.remove(); };
  }, [mapRef, result, visible]);

  const state = (on, shown = true, hidden = 'Hidden in this view') => !enabled ? 'Disabled' : !on ? 'Off'
    : !result?.borders ? 'Unavailable' : !shown ? hidden : 'On';
  const entries = result ? Array.from(result.special.entries.values()) : [];
  return (
    <div className="atlas-bar">
      {visible && entries.map(entry => (
        <SpecialMap showBase={showSpecial} showClaim={showClaim && !!entry.claim} key={entry.record.id} mapRef={mapRef} entry={entry}
          frontier={result.borders?.frontier} borders={borders} shading={shading} />
      ))}
      {visible && <PoliticalMap onDetail={setDetail} mapRef={mapRef} geometry={result?.borders} borders={borders} shading={shading} />}
      {visible && labels && result?.borders && <AtlasLabels onVisibility={setCaptions} mapRef={mapRef} result={result} shield={shield} showSpecial={showSpecial} />}
      <div className="camera-presets">
        <button disabled={!result?.members.size} onClick={() => {
          onCamera();
          fit(mapRef.current, result);
        }}>Fit Arclight</button>
        <button disabled={!mapRenderKey} onClick={() => {
          onCamera();
          cameraUsed.current = true;
          const { svg, zoom } = mapRef.current;
          svg.call(zoom.transform, zoomIdentity);
        }}>Full universe</button>
      </div>
      {standard && <>
        <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Arclight territories</label>
        {children}
        <details className="map-legend">
          <summary>Legend</summary>
          <div className="atlas-key">
            <fieldset className="layer-options" disabled={!enabled}><legend className="line-description">Political layers</legend>
              <label><input type="checkbox" checked={borders} onChange={e => setBorders(e.target.checked)} /> Borders</label>
              <label><input type="checkbox" checked={shading} onChange={e => setShading(e.target.checked)} /> Shading</label>
              <label><input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} /> Labels</label>
              {!!legend.length && <label><input type="checkbox" checked={showSpecial}
                onChange={e => setShowSpecial(e.target.checked)} /> Neighbours</label>}
              {claimLabel && <label className="claim-toggle">
                <input type="checkbox" checked={showClaim} onChange={e => setShowClaim(e.target.checked)} />
                <svg width="30" height="12" aria-hidden="true">
                  <path d="M0 6H30" stroke={symbols.claim.color} strokeWidth="2" strokeDasharray={symbols.claim.dash} />
                </svg>
                {claimLabel}
              </label>}
            </fieldset>
            <div className="line-key">
              <span>Frontier · {state(borders)}</span>
              <span>Duchy · {state(borders)}</span>
              <span>Sector · {state(borders, detail, 'Hidden at this zoom')}</span>
              <span className="shade-key">
                {Object.values(duchies).map(({ name, color }) => (
                  <i key={name} style={{ backgroundColor: color }} />
                ))} Shading · {state(shading)}</span>
              <span>Labels · {state(labels, captions)}</span>
              {legend.map(record => {
                const type = record.classification;
                const symbol = symbols[type];
                return <span className="special-key" key={type}>
                  <svg width="32" height="12" aria-hidden="true">
                    <path d="M0 6H32" stroke={symbol.color} strokeWidth="2" strokeDasharray={symbol.dash} />
                  </svg>
                  {record.status} · {state(showSpecial, borders || shading, 'Borders and shading off')}<b className="line-description">, {symbol.description}</b>
                </span>;
              })}
              {claimLabel && <span className="claim-key">Claim · {state(showClaim, borders || shading, 'Borders and shading off')}
                {enabled && showClaim && (borders || shading) &&
                  ' · ' + [borders && 'dashes', shading && 'hatch'].filter(Boolean).join(' + ')}
              </span>}
            </div>
            <div className="duchies">
              {Object.values(duchies).map(duchy => (
                <span key={duchy.name}>
                  <i style={{ borderColor: duchy.color, color: duchy.color }} />
                  {duchy.name} <b>{result ? Array.from(result.members.values()).filter(m => m.duchy === duchy).length : '…'}</b>
                </span>
              ))}
            </div>
          </div>
        </details>
        {!!result?.special.errors.length && <span role="status">Special overlay incomplete — {result.special.errors.at(-1)}</span>}
        {(error || !!result?.errors.length) && <span role="status">Arclight overlay incomplete</span>}
      </>}
    </div>
  );
}
