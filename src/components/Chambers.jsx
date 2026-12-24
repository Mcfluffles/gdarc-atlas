import React, { useEffect } from 'react';
import { zoomTransform } from 'd3';
import { useCogcOverlay } from '../contexts/CogcOverlayContext';
import { cogcSummary, programName, urgency, utc } from '../utils/snapshot';

const symbols = {
  Inactive:['✕','#ff8095'], Overdue:['▲','#ff9964'], 'Due soon':['◆','#ffda77'],
  Unknown:['?','#cbd3e2'], 'Awaiting update':['◷','#dbb1ff'], Open:['■','#83caff'], Funded:['●','#66dbc3']
};

export function ChamberLegend() {
  const { mode,counts,stale,matches,overlayProgram } = useCogcOverlay();
  if (mode === 'off') return null;
  return <div className="chamber-key" aria-live="polite">
    <strong>{mode === 'program' ? '○ '+overlayProgram : 'COGC upkeep'} · {matches.size} planets</strong>
    {mode === 'upkeep' && <>
      {urgency.map(state => <span key={state}><b style={{color:symbols[state][1]}}>{symbols[state][0]}</b> {state} {counts[state]}</span>)}
      <span>┄ Stale {stale}</span><small>Number = planets · most urgent shown</small>
    </>}
  </div>;
}

// Only change one inherited scale on zoom. Markers cannot intercept a star,
// lane, Gateway or territory action.
export function UpkeepLayer({ mapRef,mapRenderKey }) {
  const { systems,mode } = useCogcOverlay();
  useEffect(() => {
    if (mode !== 'upkeep' || !mapRenderKey || !mapRef.current) return;
    const {svg,g,zoom} = mapRef.current;
    const layer = g.append('g').attr('class','upkeep-layer').attr('aria-hidden','true');
    g.selectAll('rect[id]').each(function() {
      const group = systems.get(this.id);
      if (!group) return;
      const {count,state,stale} = group;
      const box = this.getBBox();
      const badge = layer.append('g').attr('transform','translate('+(box.x+box.width/2)+','+(box.y+box.height/2)+')')
        .append('g').attr('class','upkeep-badge').attr('data-state',state);
      badge.append('text').attr('fill',symbols[state][1]).attr('x',-14).attr('y',-6)
        .attr('text-anchor','middle').text(symbols[state][0]+(count > 1 ? count : ''));
      if (stale) badge.append('path').attr('d','M-21,-3h15').attr('stroke','#fff').attr('stroke-dasharray','3 2');
    });
    function resize() {
      const node = svg.node(), box = node.viewBox.baseVal;
      const scale = Math.min(node.clientWidth/box.width,node.clientHeight/box.height)*zoomTransform(node).k;
      if (scale > 0) layer.style('--marker-scale',Math.min(1/scale,2.8));
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(svg.node());
    zoom.on('zoom.chambers',resize);
    return () => { observer.disconnect(); zoom.on('zoom.chambers',null); layer.remove(); };
  },[systems,mode,mapRef,mapRenderKey]);
  return null;
}

const date = ms => <time dateTime={new Date(ms).toISOString()}>{utc(ms)}</time>;
function stamp(label,ms,now) {
  if (!Number.isFinite(ms)) return null;
  const hours = Math.max(0, Math.floor((now-ms)/3600000));
  return <div>{label} · {date(ms)} {hours >= 24 ? '('+Math.floor(hours/24)+'d)' : '('+hours+'h)'}</div>;
}

export function ChamberCard({ result:r }) {
  const {bill,evidence,next,last,now} = r;
  return <section className="cogc-detail">
    <strong>COGC · {cogcSummary(r)}</strong>
    {evidence && <div>{!r.eligible && r.status !== 'potential' && programName(r.program)+' · '}
      {date(evidence.StartEpochMs)} – {date(evidence.EndEpochMs)}</div>}
    {next && <div>Next · {programName(next.ProgramType)} · {date(next.StartEpochMs)}</div>}
    <details>
      <summary>Upkeep · <b style={{color:symbols[r.upkeep][1]}}>{r.upkeep}</b>{r.stale && ' · Stale'}
        {bill.due && <span>Due {date(bill.due)}</span>}</summary>
      {bill.state !== r.upkeep && <div>Bill · {bill.state}</div>}
      {bill.items.length ? <table aria-label="Upkeep contributions">
        <thead><tr><th>Item</th><th aria-label="Contributed">Given</th><th>Required</th><th aria-label="Outstanding">Left</th></tr></thead>
        <tbody>{bill.items.map(m => <tr key={m.Ticker}><th scope="row">{m.Ticker}</th>
          <td>{m.CurrentAmount}</td><td>{m.Amount}</td><td>{m.outstanding}</td></tr>)}</tbody>
      </table> : <div>No complete bill available</div>}
      <div>{r.reason}</div>
      {last && <div>Last report · {programName(last.type)} ({last.source}){last.end && <> · reported end {date(last.end)}</>}</div>}
      {stamp('First seen',last?.seen,now)}
      {stamp('Bill first seen',r.billSeen,now)}
      {stamp('Planet source',r.source,now)}
      {stamp('Layer checked',r.fetched,now)}
      <div>Evaluated · {date(now)}</div>
    </details>
  </section>;
}
