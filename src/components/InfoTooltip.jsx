import React, { useState } from 'react';
import { Info, BadgeCent, Globe, Truck, BookOpen, Anchor, Earth, Cloud } from 'lucide-react';

const InfoTooltip = () => {
  const [isTooltipVisible, setIsTooltipVisible] = useState(false);

  return (
    <div className="info-tooltip-container"
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setIsTooltipVisible(false); }}
      onPointerLeave={e => { if (e.pointerType === 'mouse' && !e.currentTarget.contains(document.activeElement)) setIsTooltipVisible(false); }}
      onKeyDown={e => {
        if (e.key === 'Escape' && isTooltipVisible) {
          e.preventDefault();
          setIsTooltipVisible(false);
          e.currentTarget.querySelector('button').focus();
        }
      }}>
      <button type="button" aria-label="Symbol help" aria-expanded={isTooltipVisible}
        onPointerEnter={e => { if (e.pointerType === 'mouse') setIsTooltipVisible(true); }}
        onClick={e => setIsTooltipVisible(e.detail && e.nativeEvent.pointerType === 'mouse' ? true : !isTooltipVisible)}>
        <Info size={20} aria-hidden="true" />
      </button>
      {isTooltipVisible && (
        <div className="tooltip" tabIndex={0} role="region" aria-label="Symbol legend">
          <h4 style={{ margin: '0 0 10px 0' }}>Symbol Legend</h4>
          <h5 style={{ margin: '10px 0 5px 0' }}>Planet Types:</h5>
          <ul style={{ padding: 0, margin: 0, listStyle: 'none' }}>
            <li><Earth size={16} style={{marginRight: '5px', color: '#f7a600'}} /> Rocky Planet</li>
            <li><Cloud size={16} style={{marginRight: '5px', color: '#f7a600'}} /> Gas Giant</li>
          </ul>
          <h5 style={{ margin: '10px 0 5px 0' }}>Resources:</h5>
          <ul style={{ padding: 0, margin: 0, listStyle: 'none' }}>
            <li>🪨 - Mineral resource</li>
            <li>💨 - Gaseous resource</li>
            <li>💧 - Liquid resource</li>
          </ul>
          <h5 style={{ margin: '10px 0 5px 0' }}>Facilities:</h5>
          <ul style={{ padding: 0, margin: 0, listStyle: 'none' }}>
            <li><BadgeCent size={16} style={{marginRight: '5px', color: '#f7a600'}} /> - Local Market</li>
            <li><Globe size={16} style={{marginRight: '5px', color: '#f7a600'}} /> - Chamber of Commerce</li>
            <li><Truck size={16} style={{marginRight: '5px', color: '#f7a600'}} /> - Warehouse</li>
            <li><BookOpen size={16} style={{marginRight: '5px', color: '#f7a600'}} /> - Administration Center</li>
            <li><Anchor size={16} style={{marginRight: '5px', color: '#f7a600'}} /> - Shipyard</li>
          </ul>

          {/* EXCESSIVE COMMENTING: Heuristic disclaimer completely eradicated, as the availability filter relies on accurate total plot capacities retrieved from the bulk API. */}

          <h5 style={{ margin: '10px 0 5px 0' }}>Planet Rating:</h5>
          <ul style={{ padding: 0, margin: 0, listStyle: 'none' }}>
            <li>Start at <strong>3★</strong>. Deduct stars by environment penalties.</li>
            <li>Penalties:</li>
            <ul style={{ paddingLeft: '16px', margin: '4px 0', listStyle: 'circle' }}>
              <li><code>MCG</code>,<code>SEA</code>: 0</li>
              <li><code>BL</code>, <code>INS</code>, <code>HSE</code>, <code>AEF</code>: −1</li>
              <li><code>MGC</code>, <code>TSH</code>: −2</li>
            </ul>
          </ul>

          <p style={{ margin: '8px 0 0 0' }}>
            Examples:
            <br/>• <code>HSE</code>: 3 − 1 = <strong>2★</strong>
            <br/>• <code>HSE+INS</code>: 3 − (1+1) = <strong>1★</strong>
            <br/>• <code>MGC</code>: 3 − 2 = <strong>1★</strong>
            <br/>• <code>TSH+HSE</code>: 3 − (2+1) = <strong>0★</strong>
            <br/>• <code>SEA</code> or <code>MCG</code> only: <strong>3★</strong>
          </p>
        </div>
      )}
    </div>
  );
};

export default InfoTooltip;