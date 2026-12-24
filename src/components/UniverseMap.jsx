import DataStatus from './DataStatus';
import { RouteComparison, useRoutes } from './RouteComparison';
import { NetworkTools, NetworkLayer, GatewayInspector, focusSystems } from './GatewayNetwork';
import { matchesCogc } from '../utils/snapshot';
import React, { useEffect, useContext, useRef, useCallback, useState } from 'react';
import Sidebar from './Sidebar';
import Territories, { fit } from './Territories';
import DataPointOverlay from './DataPointOverlay';
import GatewayLayer from './GatewayLayer';
import * as d3 from 'd3';
import { GraphContext } from '../contexts/GraphContext';
import { SelectionContext } from '../contexts/SelectionContext';
import { useCogcOverlay } from '../contexts/CogcOverlayContext';
import { useMapMode, MAP_MODES, GATEWAY_STRATEGIES } from '../contexts/MapModeContext';
import { addMouseEvents, drawGatewayHover } from '../utils/svgUtils'; 
import { highlightPath, resetGraphState, renderGatewayVisuals } from '../utils/graphUtils';
import { calculate3DDistance } from '../utils/distanceUtils';
import { cogcPrograms } from '../constants/cogcPrograms';
import { SearchContext } from '../contexts/SearchContext';
import './UniverseMap.css';


const CX_SYSTEMS = [
  '8ecf9670ba070d78cfb5537e8d9f1b6c', // Antares
  '92029ff27c1abe932bd2c61ee4c492c7', // Benten
  'f2f57766ebaca9d69efae41ccf4d8853', // Hortus
  '49b6615d39ccba05752b3be77b2ebf36', // Moria
  'a4ba8b12739da65efc2b518703652ee1', // Arclight
  'afda9bea7f948f4a066a8882cdfa9055'  // Hubur
];

const UniverseMap = React.memo(({ shield, collapsed, setCollapsed }) => {
  const [special, setSpecial] = useState(null);
  const revealMap = () => {
    if (window.matchMedia('(max-width: 1099px), (max-height: 600px)').matches) setCollapsed(true);
  };
  const { planetData, materials, universeData } = useContext(GraphContext);
  const { highlightSelectedSystem, selectedSystem, isPathfindingEnabled, comparing, dispatch, pathfindingSelection } = useContext(SelectionContext);
  const { overlayProgram } = useCogcOverlay();
  
  // EXCESSIVE COMMENTING: Inject `filters` array to determine if the CoGC logical toggle is actively narrowing the dataset.
  const { now, members, setMembers, searchResults, isRelativeThreshold, filters, resourceTypeFilter } = useContext(SearchContext);
  
  const { activeMode, network, networkFailed, gatewayData, setOriginById, addPlannedGateway, resetSelection, hoveredSystemId, getFtlDistance } = useMapMode();

  const routes = useRoutes();
  const route = routes.selected;
  const [showNetwork, setShowNetwork] = useState(false);
  const [showLines, setShowLines] = useState(true);
  const [inspecting, setInspecting] = useState(false);
  const [facilityId, setFacility] = useState(null);
  const facility = network?.byId.get(facilityId) || null;
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (facilityId && network && !facility) {
      setFacility(null);
      setChanged(true);
    }
  }, [facility, facilityId, network]);
  const [query, setQuery] = useState('');
  const visible = showNetwork && activeMode === MAP_MODES.STANDARD;
  const openGateway = useCallback(entry => {
    setChanged(false);
    setFacility(entry?.GatewayId || null);
    setInspecting(true);
    setCollapsed(false);
    if (entry && !isPathfindingEnabled) highlightSelectedSystem(entry.system.SystemId);
  }, [highlightSelectedSystem, isPathfindingEnabled, setCollapsed]);

  const svgRef = useRef(null);
  const graphRef = useRef(null);
  const [mapRenderKey, setMapRenderKey] = useState(0);

  const selectedProgramValue = cogcPrograms.find(program => program.display === overlayProgram)?.value;

  const handleSystemClick = useCallback((systemId) => {
    if (systemId === 'rect1') return;

    if (activeMode === MAP_MODES.STANDARD) {
        setInspecting(false);
        setFacility(null);
        highlightSelectedSystem(systemId);
    } 
    else if (activeMode === MAP_MODES.GATEWAY) {
        if (gatewayData.strategy === GATEWAY_STRATEGIES.SINGLE) {
            if (!gatewayData.originA) {
                setOriginById(systemId, 'A');
            } else {
                if (gatewayData.originA.SystemId === systemId) {
                    resetSelection();
                } else {
                    const targetSystem = universeData[systemId][0];
                    const dist = calculate3DDistance(gatewayData.originA, targetSystem);
                    
                    const ftlDist = getFtlDistance(gatewayData.originA.SystemId, targetSystem.SystemId);

                    addPlannedGateway({
                        id: Date.now().toString(),
                        sourceId: gatewayData.originA.SystemId,
                        targetId: targetSystem.SystemId,
                        source: gatewayData.originA.Name,
                        target: targetSystem.Name,
                        distance: dist.toFixed(2),
                        ftlDistance: ftlDist !== Infinity ? ftlDist.toFixed(1) : "Infinity"
                    });
                    
                    resetSelection();
                }
            }
        } 
        else if (gatewayData.strategy === GATEWAY_STRATEGIES.DUAL) {
            if (!gatewayData.originA) {
                setOriginById(systemId, 'A');
            } else if (!gatewayData.originB) {
                if (gatewayData.originA.SystemId !== systemId) {
                    setOriginById(systemId, 'B');
                }
            } else {
                resetSelection(); 
            }
        }
    }
  }, [activeMode, gatewayData, highlightSelectedSystem, setOriginById, addPlannedGateway, resetSelection, universeData, getFtlDistance]);

  const attachClickEvents = useCallback((g) => {
    g.selectAll('rect[id]').on('click', function() {
      const systemId = d3.select(this).attr('id').replace('#', '');
      handleSystemClick(systemId);
    });
  }, [handleSystemClick]);

  useEffect(() => {
    let cancelled = false;

    d3.xml(`${process.env.PUBLIC_URL}/PrUn_universe_map_normalized.svg`).then(data => {
      if (cancelled) return;
      const svgNode = data.documentElement;
      const container = document.getElementById('map-container');

      while (container.firstChild) container.removeChild(container.firstChild);
      container.appendChild(svgNode);

      const svg = d3.select(svgNode);
      const g = svg.append('g');

      while (svgNode.firstChild && svgNode.firstChild !== g.node()) {
        g.node().appendChild(svgNode.firstChild);
      }

      g.selectAll('rect').each(function() {
        const systemId = d3.select(this).attr('id');
        if (CX_SYSTEMS.includes(systemId)) {
          d3.select(this).attr('rx', '2').attr('ry', '2');
        }
      });

      const zoom = d3.zoom()
        .scaleExtent([1, 20])
        .on('zoom', (event) => {
          g.attr('transform', event.transform);
        });

      // D3 routes a double tap through its double-click handler with a
      // touchend event. Rapid system picks must not also zoom the camera.
      const defaultFilter = zoom.filter();
      zoom.filter(event => {
        const doubleTap = event.type === 'touchend' || event.type === 'dblclick';
        return defaultFilter(event) && !(doubleTap && event.target.matches('rect[id]:not(#rect1)'));
      });
      svg.call(zoom);

      svgRef.current = svgNode;
      graphRef.current = { svg, g, zoom };
      setMapRenderKey(prev => prev + 1);
    });

    return () => {
      cancelled = true;
      graphRef.current = null;
      if (svgRef.current) {
        const container = document.getElementById('map-container');
        if (container && container.contains(svgRef.current)) {
          container.removeChild(svgRef.current);
        }
      }
    };
  }, []);

  useEffect(() => {
    if (graphRef.current) {
      const clearHover = addMouseEvents(
          graphRef.current.g, 
          searchResults, 
          materials, 
          isRelativeThreshold, 
          selectedProgramValue,
          activeMode,
          gatewayData,
          universeData,
          resourceTypeFilter, now, planetData, filters.includeSchedule
      );
      attachClickEvents(graphRef.current.g);
      return clearHover;
    }
  }, [mapRenderKey, searchResults, materials, isRelativeThreshold, selectedProgramValue, activeMode, gatewayData, attachClickEvents, universeData, resourceTypeFilter, now, planetData, filters.includeSchedule]);

  useEffect(() => {
    if (!graphRef.current || !universeData) return;
    const { svg } = graphRef.current;

    resetGraphState(null, MAP_MODES.STANDARD);
    if (activeMode === MAP_MODES.GATEWAY) {
        renderGatewayVisuals(svg, gatewayData, universeData);
    } else {
        const endpoints = isPathfindingEnabled ? pathfindingSelection : selectedSystem ? [selectedSystem] : [];
        highlightPath(route?.systems || endpoints, route?.legs || []);
    }
  }, [mapRenderKey, activeMode, gatewayData, universeData, isPathfindingEnabled, selectedSystem, pathfindingSelection, route, searchResults]);

  useEffect(() => {
      if (activeMode === MAP_MODES.GATEWAY && graphRef.current) {
          const { g } = graphRef.current;
          if (hoveredSystemId) {
              drawGatewayHover(g, hoveredSystemId, gatewayData, universeData);
          } else {
              g.selectAll('.rubber-band').remove();
          }
      }
  }, [hoveredSystemId, activeMode, gatewayData, universeData]);

  // One non-interactive marker, independent of search, territory rings and routes.
  useEffect(() => {
    if (!mapRenderKey || !selectedSystem || isPathfindingEnabled || activeMode !== MAP_MODES.STANDARD) return;
    const { g } = graphRef.current;
    const star = g.node().ownerSVGElement.getElementById(selectedSystem);
    if (!star) return;
    const box = star.getBBox();
    // Leave the lower arc open for the native system name.
    const outline = g.append('path').attr('class', 'selection-ring')
      .attr('transform', `translate(${box.x + box.width / 2},${box.y + box.height / 2})`)
      .attr('d', 'M-12 9A15 15 0 1 1 12 9')
      .attr('pointer-events', 'none').attr('fill', 'none')
      .attr('vector-effect', 'non-scaling-stroke');
    return () => { outline.remove(); };
  }, [mapRenderKey, selectedSystem, isPathfindingEnabled, activeMode]);

  const isCogcFilterActive = filters && filters.cogcProgram && filters.cogcProgram.length > 0;

  const applyCogcOverlay = useCallback(() => {
    if (!graphRef.current) return;
    const { g } = graphRef.current;
    
    g.selectAll('.cogc-overlay-rect').remove();

    // EXCESSIVE COMMENTING: Exclusivity trap. If the visual dropdown is completely clear OR the restrictive search toggle is actively running logic filtering, bypass the SVG styling entirely to prevent double-saturation visual noise!
    if (!overlayProgram || isCogcFilterActive) {
      g.selectAll('rect').classed('cogc-overlay', false).property('cogcOverlayRect', null);
      return;
    }

    g.selectAll('rect').each(function() {
      const rect = d3.select(this);
      const systemId = d3.select(this).attr('id');
      const planets = planetData[systemId];

      if (planets?.some(planet => matchesCogc(planet, selectedProgramValue, now, filters.includeSchedule))) {
        rect.classed('cogc-overlay', true);
        const x = parseFloat(rect.attr('x'));
        const y = parseFloat(rect.attr('y'));
        const width = parseFloat(rect.attr('width'));
        const height = parseFloat(rect.attr('height'));
        const scaleUp = 4;
        const isCX = CX_SYSTEMS.includes(systemId);
        const borderRadius = isCX ? '4' : '50%';

        const overlayRect = g.append('rect')
          .attr('class', 'cogc-overlay-rect')
          .attr('stroke-dasharray', planets.some(p => matchesCogc(p, selectedProgramValue, now)) ? null : '4 3')
          .attr('x', x - scaleUp/2)
          .attr('y', y - scaleUp/2)
          .attr('width', width + scaleUp)
          .attr('height', height + scaleUp)
          .attr('fill', 'none')
          .attr('stroke', '#56c7f7')
          .attr('stroke-width', '3px')
          .attr('rx', borderRadius)
          .attr('ry', borderRadius);
        rect.property('cogcOverlayRect', overlayRect);
      } else {
        rect.classed('cogc-overlay', false);
        rect.property('cogcOverlayRect', null);
      }
    });
  }, [overlayProgram, planetData, selectedProgramValue, isCogcFilterActive, now, filters.includeSchedule]); // EXCESSIVE COMMENTING: Bound the exclusivity boolean into the dependency array.

  useEffect(() => {
    applyCogcOverlay();
  }, [mapRenderKey, applyCogcOverlay]);

  return (
    <div className="map-column">
      <Territories shield={shield} mapRef={graphRef} mapRenderKey={mapRenderKey}
        standard={activeMode === MAP_MODES.STANDARD} onMembers={setMembers} onSpecial={setSpecial} onCamera={revealMap}>
        {isPathfindingEnabled && <>
          <label><input type="checkbox" checked={comparing} onChange={() => {
            setInspecting(false);
            setFacility(null);
            if (!comparing) setCollapsed(false);
            dispatch({ type: 'compare' });
          }} /> Compare Gateway routes</label>
          {comparing && <button onClick={() => { setInspecting(false); setFacility(null); setCollapsed(false); }}>Itinerary</button>}
          {!comparing && <span>{routes.problem || (routes.distance === null ? 'No conventional route' : 'Shortest distance')}</span>}
        </>}
        <NetworkTools network={network} failed={networkFailed} enabled={showNetwork} lines={showLines}
          toggle={setShowNetwork} toggleLines={setShowLines} browse={() => openGateway(null)} />
        <DataStatus />
        {changed && <span role="status">Selected installation removed in a snapshot update.</span>}
      </Territories>
      <div className="map-row">
        <div id="map-container">
          <DataPointOverlay mapRef={graphRef} mapRenderKey={mapRenderKey} />
          {activeMode === MAP_MODES.STANDARD && network && (visible || route?.crossings > 0) && <NetworkLayer mapRef={graphRef} mapRenderKey={mapRenderKey}
            network={network} markers={visible} lines={visible && showLines} route={comparing ? route : null} selected={facility} open={openGateway} />}
          <GatewayLayer mapRef={graphRef} mapRenderKey={mapRenderKey} />
        </div>
        <Sidebar panelTitle={visible && inspecting ? 'Gateway inspector' : comparing ? 'Route details' : 'System details'}
          networkPanel={visible && inspecting && network ?
          <GatewayInspector network={network} selected={facility} open={openGateway} query={query} setQuery={setQuery}
            close={() => { setInspecting(false); setFacility(null); }}
            focus={entries => {
              revealMap();
              focusSystems(graphRef.current, entries.map(entry => entry.system.SystemId));
            }} /> : comparing && <RouteComparison routes={routes} focus={ids => {
              revealMap();
              focusSystems(graphRef.current, ids);
            }} />} special={special} onFocus={entry => {
          revealMap();
          fit(graphRef.current, entry);
        }} members={members} isCollapsed={collapsed} setIsCollapsed={setCollapsed} />
      </div>
    </div>
  );
});

export default UniverseMap;
