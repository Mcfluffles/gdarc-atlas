import { useEffect, useRef, useState } from 'react';
import AtlasLabels from './AtlasLabels';
import PoliticalMap from './PoliticalMap';
import { zoomIdentity } from 'd3';
import duchies from '../territories.json';
import { resolveTerritories } from '../utils/territories';
import { useDataPoints } from '../contexts/DataPointContext';

function fit({ svg, zoom }, { members, borders }) {
  const node = svg.node();
  const box = node.viewBox.baseVal;
  const { width, height } = node.getBoundingClientRect();
  // Default SVG xMidYMid meet leaves extra visible space along one axis.
  const unit = Math.min(width / box.width, height / box.height);
  const points = Array.from(members.values());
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

export default function Territories({ shield, mapRef, mapRenderKey, standard, onMembers, onCamera }) {
  const { records, error } = useDataPoints();
  const [enabled, setEnabled] = useState(true);
  const [borders, setBorders] = useState(true);
  const [shading, setShading] = useState(true);
  const [labels, setLabels] = useState(true);
  const [result, setResult] = useState(null);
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
    const resolved = resolveTerritories(records.universe, records.stars, map.g.node());
    setResult(resolved);
    onMembers(resolved.members);
    if (resolved.errors.length) console.warn('Incomplete Arclight territories', resolved.errors);
    if (!cameraUsed.current && resolved.members.size) {
      fit(map, resolved);
      cameraUsed.current = true;
    }
  }, [mapRef, mapRenderKey, records, onMembers]);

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

  return (
    <div className="atlas-bar">
      {visible && <PoliticalMap mapRef={mapRef} geometry={result?.borders} borders={borders} shading={shading} />}
      {visible && labels && result?.borders && <AtlasLabels mapRef={mapRef} result={result} shield={shield} />}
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
      {standard && <>
        <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Arclight territories</label>
        <details open={window.innerWidth >= 1100}>
          <summary>Legend</summary>
          <div className="atlas-key">
            <div className="layer-options">
              <label><input type="checkbox" checked={borders} onChange={e => setBorders(e.target.checked)} /> Borders</label>
              <label><input type="checkbox" checked={shading} onChange={e => setShading(e.target.checked)} /> Shading</label>
              <label><input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} /> Labels</label>
            </div>
            <div className="line-key">
              <span>Frontier<b className="line-description">, thick gold line</b></span>
              <span>Duchy<b className="line-description">, thin solid line</b></span>
              <span>Sector<b className="line-description">, fine dashed line at regional zoom</b></span>
            </div>
            <div className="duchies">
              {Object.values(duchies).map(duchy => (
                <span key={duchy.name}>
                  <i style={{ borderColor: duchy.color }} />
                  {duchy.name} <b>{result ? Array.from(result.members.values()).filter(m => m.duchy === duchy).length : '…'}</b>
                </span>
              ))}
            </div>
          </div>
        </details>
        {(error || !!result?.errors.length) && <span role="status">Arclight overlay incomplete</span>}
      </>}
    </div>
  );
}
