import { matchesCogc, resolveCogc, cogcSummary, cogcLabel, freshness } from '../utils/snapshot';
import React, { useState, useContext, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import { facilities, hasFacilities, planetCode } from '../utils/searchFilters';
import DuchyBrowser from './DuchyBrowser';
import { ChevronRight, ChevronLeft, Earth, Cloud, Thermometer, Gauge, Weight, Users, X, Plus } from 'lucide-react';
import { GraphContext } from '../contexts/GraphContext';
import { SearchContext } from '../contexts/SearchContext';
import { SelectionContext } from '../contexts/SelectionContext';
import { useCogcOverlay } from '../contexts/CogcOverlayContext';
import { useMapMode, MAP_MODES, GATEWAY_STRATEGIES } from '../contexts/MapModeContext';
import { cogcPrograms } from '../constants/cogcPrograms';
import { phaseMultiplier } from '../constants/phaseMultiplier';
import { colors } from '../config/config';

// --- Reusing Existing Helper Components (ResourceIcon, etc.) ---
const ResourceIcon = ({ type }) => {
  let icon = '❓';
  switch (type) {
    case 'MINERAL': icon = '🪨'; break;
    case 'GASEOUS': icon = '💨'; break;
    case 'LIQUID': icon = '💧'; break;
    default: icon = '❓'; break;
  }
  return <span title={type}>{icon}</span>;
};

// Render above the scrolling pane, on the side with room for the workforce table.
function PlanetHint({ label, icon, children }) {
  const [position, setPosition] = useState(null);
  const show = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    const panel = event.currentTarget.closest('#inspector')?.getBoundingClientRect();
    if (label === 'Workforce' && panel?.left > 284 && window.innerHeight > 224) {
      setPosition({ right: window.innerWidth - panel.left + 8, top: Math.max(6, Math.min(window.innerHeight - 214, rect.top)) });
      return;
    }
    const below = window.innerHeight - rect.bottom > rect.top;
    setPosition({
      maxHeight: Math.max(40, (below ? window.innerHeight - rect.bottom : rect.top) - 10),
      right: Math.max(6, Math.min(window.innerWidth - 276, window.innerWidth - rect.right)),
      ...(below ? { top: rect.bottom + 4 } : { bottom: window.innerHeight - rect.top + 4 })
    });
  };
  return <>
    <button className="planet-condition-icon" aria-label={label} aria-expanded={!!position}
      onPointerEnter={e => { if (e.pointerType === 'mouse') show(e); }}
      onPointerLeave={() => setPosition(null)} onBlur={() => setPosition(null)}
      onFocus={event => { if (label === 'Workforce') show(event); }}
      onClick={show} onKeyDown={e => {
        if (e.key === 'Escape' && position) {
          e.preventDefault();
          setPosition(null);
        }
      }}>{icon}</button>
    {position && ReactDOM.createPortal(
      <div role="status" className="planet-hint" style={position}>{children}</div>, document.body)}
  </>;
}

const PlanetTypeIcon = ({ isRocky, cogcProgram }) => {
  const IconComponent = isRocky ? Earth : Cloud;
  const typeText = isRocky ? "Rocky Planet" : "Gas Giant";

  return (
    <PlanetHint label={typeText} icon={<IconComponent />}>
          <strong>{typeText}</strong>
          {cogcProgram && <div>{cogcLabel(cogcProgram)}</div>}
    </PlanetHint>
  );
};

const PlanetConditionIcon = ({ condition, value, ticker }) => {
  let IconComponent;
  let tooltipContent;
  let iconColor;

  const isLow = (condition, value) => {
    switch (condition) {
      case 'gravity': return value < 0.25;
      case 'temperature': return value < -25.0;
      case 'pressure': return value < 0.25;
      default: return false;
    }
  };

  switch (condition) {
    case 'gravity':
      IconComponent = Weight;
      tooltipContent = `Gravity: ${value.toFixed(2)} (${ticker})`;
      iconColor = isLow(condition, value) ? '#98baff' : '#ff8984';
      break;
    case 'temperature':
      IconComponent = Thermometer;
      tooltipContent = `Temperature: ${value.toFixed(2)}°C (${ticker})`;
      iconColor = isLow(condition, value) ? '#98baff' : '#ff8984';
      break;
    case 'pressure':
      IconComponent = Gauge;
      tooltipContent = `Pressure: ${value.toFixed(2)} atm (${ticker})`;
      iconColor = isLow(condition, value) ? '#98baff' : '#ff8984';
      break;
    default:
      return null;
  }

  return (
    <PlanetHint label={tooltipContent} icon={<IconComponent color={iconColor} />}>
      {tooltipContent}
    </PlanetHint>
  );
};

export const WorkforceIcon = ({ planetId, populationData, now }) => {
  const data = populationData ? populationData[planetId] : null;

  if (!data) return <PlanetHint label="Workforce" icon={<Users color="#bacbdf" />}>
    Workforce unknown · No report
  </PlanetHint>;

  const tiers = ['Pioneer', 'Settler', 'Technician', 'Engineer', 'Scientist'];
  let totalOpenJobs = 0;
  let totalUnemployed = 0;

  tiers.forEach(tier => {
    const tierData = data.Workforce[tier];
    if (tierData) {
      totalOpenJobs += tierData.OpenJobs;
      totalUnemployed += tierData.Unemployed;
    }
  });

  const totalPop = tiers.reduce((sum, tier) => sum + (data.Workforce[tier]?.Population || 0), 0);


  let iconColor = '#888888'; 
  if (totalOpenJobs > 0) iconColor = '#ff8984';
  else if (totalUnemployed > 0) iconColor = '#66ff66';

  return (
    <PlanetHint label="Workforce" icon={<Users color={iconColor} />}>
      <strong>Population: {totalPop.toLocaleString('en-US')}</strong>
      <div>{new Date(data.Timestamp).toISOString().slice(0, 10)} UTC
        {freshness(data, now) === 'Stale' && <strong className="stale"> · Stale</strong>}
      </div>
      <table className="workforce">
        <thead><tr><th>Tier</th><th>Unemployed</th><th>Open jobs</th></tr></thead>
        <tbody>{tiers.map(tier => {
          const wf = data.Workforce[tier];
          return wf && <tr key={tier}><td>{tier}</td><td>{wf.Unemployed}</td><td>{wf.OpenJobs}</td></tr>;
        })}</tbody>
      </table>
    </PlanetHint>
  );
};

const GatewayLegend = () => (
    <div className="gateway-legend">
      <h4>Distance Legend (pc)</h4>
      <div className="legend-items">
        <div className="legend-item"><span className="color-box" style={{background: colors.gateway.under10}}></span> &lt; 10</div>
        <div className="legend-item"><span className="color-box" style={{background: colors.gateway.under15}}></span> 10 - 15</div>
        <div className="legend-item"><span className="color-box" style={{background: colors.gateway.under20}}></span> 15 - 20</div>
        <div className="legend-item"><span className="color-box" style={{background: colors.gateway.under25}}></span> 20 - 25</div>
        <div className="legend-item"><span className="color-box" style={{background: colors.gateway.over25}}></span> &gt; 25</div>
      </div>
    </div>
);

const systemLabel = system => system.Name === system.NaturalId ? system.Name : system.Name + ' · ' + system.NaturalId;

const Sidebar = ({ panelTitle = "System details", networkPanel, members, special, onFocus, isCollapsed, setIsCollapsed }) => {
  const { universeData, planetData, materials, populationData } = useContext(GraphContext);
  const { selectedSystem, selectionRevision, isPathfindingEnabled, highlightSelectedSystem } = useContext(SelectionContext);
  const picker = useRef(null);
  const systems = useMemo(() => Object.values(universeData).map(([system]) => system)
    .sort((a, b) => a.NaturalId.localeCompare(b.NaturalId)), [universeData]);
  // Exiting Pathfinding is not a new selection. Leave the current drawer alone.
  const lastSelection = useRef(selectionRevision);
  React.useEffect(() => {
    if (lastSelection.current === selectionRevision) return;
    lastSelection.current = selectionRevision;
    if (selectedSystem && !isPathfindingEnabled) setIsCollapsed(false);
  }, [selectedSystem, selectionRevision, isPathfindingEnabled, setIsCollapsed]);
  const { now, searchMaterial, searchResults, isRelativeThreshold, isCompanySearch, filters } = useContext(SearchContext);
  const { activeMode, gatewayData, removePlannedGateway, candidateList, addPlannedGateway, addDualRoute, setHoveredSystemId } = useMapMode();
  const { overlayProgram } = useCogcOverlay();
  
  const selectedProgramValue = cogcPrograms.find(program => program.display === overlayProgram)?.value;

  const toggleSidebar = () => setIsCollapsed(!isCollapsed);

  var materialsMap = [];
  if (materials && materials.length > 0) {
    materialsMap = materials.reduce((acc, material) => {
      acc[material.MaterialId] = material;
      return acc;
    }, {});
  }

  // --- Logic Helpers ---

  const isCardHighlighted = (planet, match) => {
    if (match && (match.type !== 'material' || filters.facilities.length)) return true;
    return overlayProgram && !filters.cogcProgram?.length && matchesCogc(planet, selectedProgramValue, now, filters.includeSchedule);
  };

  const isConditionAbnormal = (condition, value) => {
    switch (condition) {
      case 'gravity': return value < 0.25 || value > 2.5;
      case 'temperature': return value < -25.0 || value > 75.0;
      case 'pressure': return value < 0.25 || value > 2.0;
      default: return false;
    }
  };

  const getConditionTicker = (condition, value) => {
    switch (condition) {
      case 'gravity': return value < 0.25 ? 'MGC' : 'BL';
      case 'temperature': return value < -25.0 ? 'INS' : 'TSH';
      case 'pressure': return value < 0.25 ? 'SEA' : 'HSE';
      default: return '';
    }
  };

  const maxConcentrations = useMemo(() => {
    const maxConc = {};
    if (planetData) {
      Object.values(planetData).flat().forEach(planet => {
        planet.Resources.forEach(resource => {
          const conc = resource.Factor * phaseMultiplier[resource.ResourceType];
          if (!maxConc[resource.MaterialId] || conc > maxConc[resource.MaterialId]) {
            maxConc[resource.MaterialId] = conc;
          }
        });
      });
    }
    return maxConc;
  }, [planetData]);

  const ConcentrationBar = ({ concentration, materialId, resourceType }) => {
    const maxConcentration = maxConcentrations[materialId] || concentration;
    const percentage = isRelativeThreshold
      ? (concentration * phaseMultiplier[resourceType] / maxConcentration) * 100
      : concentration * 100;
    const hue = (percentage / 100) * 120; 
    const backgroundColor = `hsl(${hue}, 100%, 50%)`;

    return (
      <div className="concentration-bar-container-sb">
        <div className="concentration-bar-sb" style={{ width: `${percentage}%`, backgroundColor, height: '100%' }} />
      </div>
    );
  };

  // --- Render Functions ---

  const renderPlanets = () => {
    const planets = selectedSystem ? planetData[selectedSystem] : null;
    const sortedPlanets = planets ? [...planets].sort((a, b) => a.PlanetNaturalId.localeCompare(b.PlanetNaturalId)) : null;

    return (
      <>
        {sortedPlanets && sortedPlanets.map((planet) => {
          const activeCogc = (planet.HasChamberOfCommerce || planet.COGCPrograms?.length > 0) && resolveCogc(planet, now);
          const match = searchResults.find(result =>
            result.systemId === selectedSystem && planetCode(result) === planet.PlanetNaturalId);
          const shouldHighlightCard = isCardHighlighted(planet, match);
          const matchedFacilities = match && filters.facilities.length > 0 && hasFacilities(planet, filters.facilities);
          const date = (planet.FacilitiesObservedAt || planet.Timestamp)?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];

          return (
            <div key={planet.PlanetNaturalId} className={`planet-info-sb ${shouldHighlightCard ? 'highlighted' : ''}`}>
              <h3>
                <PlanetTypeIcon isRocky={planet.Surface} cogcProgram={activeCogc} />
                <span style={{ marginLeft: '5px' }}>
                  {planet.PlanetName && planet.PlanetName !== planet.PlanetNaturalId && planet.PlanetName + ' '}
                  <a href={`https://prunplanner.org/plan/${planet.PlanetNaturalId}`} className="planet-id-link" target="_blank" rel="noopener noreferrer">{planet.PlanetNaturalId}</a>
                </span>
                {isConditionAbnormal('gravity', planet.Gravity) && (
                  <PlanetConditionIcon condition="gravity" value={planet.Gravity} ticker={getConditionTicker('gravity', planet.Gravity)} />
                )}
                {isConditionAbnormal('temperature', planet.Temperature) && (
                  <PlanetConditionIcon condition="temperature" value={planet.Temperature} ticker={getConditionTicker('temperature', planet.Temperature)} />
                )}
                {isConditionAbnormal('pressure', planet.Pressure) && (
                  <PlanetConditionIcon condition="pressure" value={planet.Pressure} ticker={getConditionTicker('pressure', planet.Pressure)} />
                )}
                {populationData && (
                  <WorkforceIcon now={now} planetId={planet.PlanetNaturalId} populationData={populationData} />
                )}
              </h3>
              {activeCogc && <details className={'cogc-detail ' + activeCogc.status}>
                <summary>COGC · {cogcSummary(activeCogc)}</summary>
                {cogcLabel(activeCogc)}
              </details>}
              {matchedFacilities && <div className="facility-match">
                <strong>{filters.facilities.map(field => facilities[field]).join(' · ')}</strong>
                {date && <div>Snapshot <time dateTime={date}>{date}</time></div>}
              </div>}
              <ul>
                {planet.Resources.map((resource, idx) => {
                  const shouldHighlightResource = match && (isCompanySearch || searchMaterial.includes(resource.MaterialId));
                  
                  return (
                    <li
                      key={idx}
                      className={shouldHighlightResource ? "resource-item-sb match" : "resource-item-sb"}
                    >
                      <ResourceIcon type={resource.ResourceType} />
                      <span style={{ marginLeft: '5px', minWidth: '50px' }}>{materialsMap[resource.MaterialId]?.Ticker || 'Unknown'}</span>
                      <ConcentrationBar concentration={resource.Factor} materialId={resource.MaterialId} resourceType={resource.ResourceType} />
                      <span className="resource-percentage">
                        {isRelativeThreshold
                          ? (resource.Factor * phaseMultiplier[resource.ResourceType] / maxConcentrations[resource.MaterialId] * 100).toFixed(2)
                          : (resource.Factor * 100).toFixed(2)}%
                      </span>
                    </li>
                  );
                })}
              </ul>
              {isCompanySearch && match && <div className="company-base-indicator">Company Base</div>}
            </div>
          );
        })}
      </>
    );
  };

  const renderGatewayContent = () => (
    <div className="gateway-sidebar-content">
      <GatewayLegend />
      
      <div className="gateway-selection-info">
          {gatewayData.strategy === GATEWAY_STRATEGIES.SINGLE && (
              <>
                  <h4>Origin: {gatewayData.originA ? systemLabel(gatewayData.originA) : 'None Selected'}</h4>
                  <div className="results-list">
                      {candidateList.length === 0 ? (
                          <p className="placeholder-text">Select a system on the map to see nearby candidates.</p>
                      ) : (
                          candidateList.map(cand => (
                              <div 
                                key={cand.system.SystemId} 
                                className="planned-gateway-item"
                                onFocus={() => setHoveredSystemId(cand.system.SystemId)}
                                onBlur={() => setHoveredSystemId(null)}
                                onMouseEnter={() => setHoveredSystemId(cand.system.SystemId)}
                                onMouseLeave={() => setHoveredSystemId(null)}                 // Signal Leave
                              >
                                  <span>{systemLabel(cand.system)}</span>
                                  <span className="dist">{cand.distance.toFixed(2)} pc</span>
                                  <button className="delete-gw-btn" title="Add to Plan" onClick={() => addPlannedGateway({
                                      id: Date.now().toString(),
                                      sourceId: gatewayData.originA.SystemId,
                                      targetId: cand.system.SystemId,
                                      source: gatewayData.originA.Name,
                                      target: cand.system.Name,
                                      distance: cand.distance.toFixed(2),
                                      ftlDistance: cand.ftlDistance.toFixed(1)
                                  })}>
                                      <Plus size={16} />
                                  </button>
                              </div>
                          ))
                      )}
                  </div>
              </>
          )}
           {gatewayData.strategy === GATEWAY_STRATEGIES.DUAL && (
              <>
                  <h4>Origin A: {gatewayData.originA ? systemLabel(gatewayData.originA) : 'None'}</h4>
                  <h4>Origin B: {gatewayData.originB ? systemLabel(gatewayData.originB) : 'None'}</h4>
                  <div className="results-list">
                       {candidateList.length === 0 ? (
                           <p className="placeholder-text">Select two systems to find midpoints.</p>
                       ) : (
                           candidateList.map(cand => (
                               <div 
                                key={cand.system.SystemId} 
                                className="planned-gateway-item" 
                                style={{flexDirection:'column', alignItems:'stretch'}}
                                onFocus={() => setHoveredSystemId(cand.system.SystemId)}
                                onBlur={() => setHoveredSystemId(null)}
                                onMouseEnter={() => setHoveredSystemId(cand.system.SystemId)}
                                onMouseLeave={() => setHoveredSystemId(null)}                 // Signal Leave
                               >
                                   <div style={{display:'flex', justifyContent:'space-between'}}>
                                      <span style={{fontWeight:'bold', color:'var(--gold)'}}>{systemLabel(cand.system)}</span>
                                      <button className="delete-gw-btn" title="Add Dual Route" 
                                          onClick={() => addDualRoute(
                                              gatewayData.originA, 
                                              gatewayData.originB, 
                                              cand.system, 
                                              cand.ftlDistA, 
                                              cand.ftlDistB
                                          )}>
                                        <Plus size={16} />
                                      </button>
                                   </div>
                                   <div style={{display:'flex', justifyContent:'space-between', fontSize:'12px', marginTop:'2px', color:'var(--muted)'}}>
                                       <span>To A: {cand.distA.toFixed(2)}</span>
                                       <span>To B: {cand.distB.toFixed(2)}</span>
                                       <span style={{color:'#fff'}}>Tot: {cand.totalDist.toFixed(2)}</span>
                                   </div>
                               </div>
                           ))
                       )}
                  </div>
              </>
          )}
      </div>

      <div className="planned-gateways-section">
        <h4>Planned Gateways</h4>
        {gatewayData.plannedGateways.length === 0 ? (
            <p className="placeholder-text">No gateways planned yet.</p>
        ) : (
            <ul className="planned-list" style={{listStyle:'none', padding:0}}>
                {gatewayData.plannedGateways.map(gw => {
                    const savings = gw.ftlDistance && gw.ftlDistance !== "Infinity" 
                        ? Math.round((1 - parseFloat(gw.distance) / parseFloat(gw.ftlDistance)) * 100) 
                        : 0;

                    return (
                        <li key={gw.id} className="planned-gateway-item" style={{flexDirection: 'column', alignItems: 'flex-start', gap: '4px'}}>
                            <div style={{display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center'}}>
                                <span style={{fontWeight: 'bold', color: '#f7a600'}}>{universeData[gw.sourceId] ? systemLabel(universeData[gw.sourceId][0]) : gw.source} ↔ {universeData[gw.targetId] ? systemLabel(universeData[gw.targetId][0]) : gw.target}</span>
                                <button aria-label="Remove planned gateway" className="delete-gw-btn" onClick={() => removePlannedGateway(gw.id)}>
                                    <X size={14} />
                                </button>
                            </div>
                            <div style={{fontSize: '12px', color: '#bbb'}}>
                                Direct: <span style={{color: '#fff'}}>{gw.distance} pc</span> 
                                {" "} FTL Path: <span style={{color: '#fff'}}>{gw.ftlDistance} pc</span>
                            </div>
                            {savings > 0 && (
                                <div style={{fontSize: '12px', color: '#66ff66', fontWeight: 'bold'}}>
                                    Saves {savings}%
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
          )}
      </div>
    </div>
  );

  return (
    <div className={`sidebar ${isCollapsed ? 'collapsed' : ''}`}>
      <button aria-label={activeMode === MAP_MODES.STANDARD ? panelTitle : "Gateway results"} aria-controls="inspector" aria-expanded={!isCollapsed} className="toggle-btn" onClick={toggleSidebar}>
        {isCollapsed ? <><ChevronLeft /><span>{activeMode === MAP_MODES.STANDARD ? panelTitle : 'Gateway results'}</span></> : <ChevronRight />}
      </button>
      <div id="inspector" className="sidebar-content" hidden={isCollapsed}>
        {activeMode === MAP_MODES.STANDARD ? networkPanel || <>
          {!isCollapsed && (
            <label className="system-picker">
              System details
              <select ref={picker} value={selectedSystem || ''} onChange={e => highlightSelectedSystem(e.target.value)}>
                <option value="" disabled>Choose a system</option>
                {systems.map(({ SystemId, Name, NaturalId }) => (
                  <option key={SystemId} value={SystemId}>
                    {NaturalId}{Name !== NaturalId && ' · ' + Name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <DuchyBrowser special={special} onFocus={onFocus} key={selectionRevision} members={members} visible={!isCollapsed}
            renderPlanets={renderPlanets} picker={picker} />
        </> : !isCollapsed && renderGatewayContent()}
      </div>
    </div>
  );
};

export default Sidebar;
