import { gatewayNetwork } from '../utils/gateways';
import React, { createContext, useState, useContext, useCallback, useEffect } from 'react';
import { GraphContext } from './GraphContext';
import { calculate3DDistance } from '../utils/distanceUtils';
import { find_path } from 'dijkstrajs';

export const MAP_MODES = {
  STANDARD: 'STANDARD',
  GATEWAY: 'GATEWAY'
};

export const GATEWAY_STRATEGIES = {
  SINGLE: 'SINGLE',
  DUAL: 'DUAL'
};

const MapModeContext = createContext();

export const MapModeProvider = ({ children }) => {
  const { universeData, planetData, graph, locationsFailed } = useContext(GraphContext);

  const [activeMode, setActiveMode] = useState(MAP_MODES.STANDARD);
  const [network, setNetwork] = useState(null);
  const [networkFailed, setNetworkFailed] = useState(false);
  const [hoveredSystemId, setHoveredSystemId] = useState(null);

  const [gatewayData, setGatewayData] = useState({
    originA: null, 
    originB: null,
    strategy: GATEWAY_STRATEGIES.SINGLE,
    plannedGateways: [] 
  });

  const [candidateList, setCandidateList] = useState([]);

  const getFtlDistance = useCallback((sId, tId) => {
    if (!graph?.edges) return Infinity;
    
    const graphNodes = {};
    graph.edges.forEach(edge => {
      if (!graphNodes[edge.start]) graphNodes[edge.start] = {};
      if (!graphNodes[edge.end]) graphNodes[edge.end] = {};
      graphNodes[edge.start][edge.end] = edge.distance;
      graphNodes[edge.end][edge.start] = edge.distance;
    });

    try {
      const path = find_path(graphNodes, sId, tId);
      const rawSum = path.reduce((sum, node, i) => 
      i < path.length - 1 ? sum + graphNodes[node][path[i+1]] : sum, 0);
      return rawSum;
    } catch (e) { 
      return Infinity; 
    }
  }, [graph]);

  // Calculation Effect
  useEffect(() => {
    if (activeMode !== MAP_MODES.GATEWAY || !universeData || !graph?.edges) return;

    if (!gatewayData.originA) {
      setCandidateList([]);
      return;
    }

    if (gatewayData.strategy === GATEWAY_STRATEGIES.SINGLE) {
      const origin = gatewayData.originA;
      const results = Object.values(universeData).map(sysArr => {
        const target = sysArr[0];
        if (target.SystemId === origin.SystemId) return null;
        const direct = calculate3DDistance(origin, target);
        if (direct > 25) return null;
        
        return { 
          system: target, 
          distance: direct, 
          ftlDistance: getFtlDistance(origin.SystemId, target.SystemId) 
        };
      }).filter(Boolean).sort((a, b) => a.distance - b.distance);
      
      setCandidateList(results);
    }
    else if (gatewayData.strategy === GATEWAY_STRATEGIES.DUAL) {
      if (gatewayData.originB) {
        // We map through universeData to calculate 3D Direct and FTL distances for both legs
        const results = Object.values(universeData).map(sysArr => {
          const target = sysArr[0];
          if (target.SystemId === gatewayData.originA.SystemId || target.SystemId === gatewayData.originB.SystemId) return null;

          const distA = calculate3DDistance(gatewayData.originA, target);
          const distB = calculate3DDistance(gatewayData.originB, target);
          
          // Only suggest midpoints where both legs are within jump range (optional, but realistic)
          if (distA > 25 || distB > 25) return null;

          return {
            system: target,
            distA,
            distB,
            totalDist: distA + distB,
            ftlDistA: getFtlDistance(gatewayData.originA.SystemId, target.SystemId),
            ftlDistB: getFtlDistance(target.SystemId, gatewayData.originB.SystemId)
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.totalDist - b.totalDist)
        .slice(0, 50);

        setCandidateList(results);
      } else {
        setCandidateList([]);
      }
    }
  }, [gatewayData.originA, gatewayData.originB, gatewayData.strategy, activeMode, universeData, getFtlDistance, graph]);


  // Actions
  const toggleMode = useCallback(() => {
    setActiveMode(prev => prev === MAP_MODES.STANDARD ? MAP_MODES.GATEWAY : MAP_MODES.STANDARD);
  }, []);

  const setGatewayStrategy = useCallback((strategy) => {
    setGatewayData(prev => ({ 
      ...prev, 
      strategy,
      originB: strategy === GATEWAY_STRATEGIES.SINGLE ? null : prev.originB 
    }));
    setCandidateList([]); 
  }, []);

  const setOriginById = useCallback((systemId, slot = 'A') => {
    if (!universeData || !universeData[systemId]) return;
    const systemObj = universeData[systemId][0]; 
    setGatewayData(prev => ({
      ...prev,
      [slot === 'A' ? 'originA' : 'originB']: systemObj
    }));
  }, [universeData]);

  // Updated: Check for duplicates before adding
  const addPlannedGateway = useCallback((gateway) => {
    setGatewayData(prev => {
        // Simple check: same source/target IDs (order independent)
        const exists = prev.plannedGateways.some(g => 
            (g.sourceId === gateway.sourceId && g.targetId === gateway.targetId) ||
            (g.sourceId === gateway.targetId && g.targetId === gateway.sourceId)
        );
        
        if (exists) return prev; // Do nothing if exists

        return {
            ...prev,
            plannedGateways: [...prev.plannedGateways, gateway]
        };
    });
  }, []);

  // Add Dual Route (A->Mid + Mid->B)
  const addDualRoute = useCallback((originA, originB, midpoint, ftlDistA, ftlDistB) => {
      const route1 = {
          id: Date.now().toString() + "_1",
          sourceId: originA.SystemId,
          targetId: midpoint.SystemId,
          source: originA.Name,
          target: midpoint.Name,
          distance: calculate3DDistance(originA, midpoint).toFixed(2),
          ftlDistance: ftlDistA !== Infinity ? ftlDistA.toFixed(1) : "Infinity"
      };
      
      const route2 = {
          id: Date.now().toString() + "_2",
          sourceId: midpoint.SystemId,
          targetId: originB.SystemId,
          source: midpoint.Name,
          target: originB.Name,
          distance: calculate3DDistance(midpoint, originB).toFixed(2),
          ftlDistance: ftlDistB !== Infinity ? ftlDistB.toFixed(1) : "Infinity"
      };

      // Add both using functional update to ensure state consistency
      setGatewayData(prev => {
          // Filter duplicates for both routes
          const isDup = (g, newG) => (g.sourceId === newG.sourceId && g.targetId === newG.targetId) ||
                                     (g.sourceId === newG.targetId && g.targetId === newG.sourceId);
          
          let nextList = [...prev.plannedGateways];
          if (!nextList.some(g => isDup(g, route1))) nextList.push(route1);
          if (!nextList.some(g => isDup(g, route2))) nextList.push(route2);

          return { ...prev, plannedGateways: nextList };
      });
  }, []);

  const removePlannedGateway = useCallback((gatewayId) => {
    setGatewayData(prev => ({
      ...prev,
      plannedGateways: prev.plannedGateways.filter(g => g.id !== gatewayId)
    }));
  }, []);

  const resetSelection = useCallback(() => {
    setGatewayData(prev => ({
      ...prev,
      originA: null,
      originB: null
    }));
  }, []);

  const clearAllGateways = useCallback(() => {
    setGatewayData(prev => ({
      ...prev,
      originA: null,
      originB: null,
      plannedGateways: [] 
    }));
  }, []);

  useEffect(() => {
    if (!Object.keys(universeData || {}).length || !Object.keys(planetData || {}).length) return;
    let cancelled = false;
    fetch(`${process.env.PUBLIC_URL}/gateways.json`)
      .then(response => {
        if (!response.ok) throw Error('Gateway snapshot unavailable');
        return response.json();
      })
      .then(rows => {
        if (cancelled) return;
        const result = gatewayNetwork(rows, Object.values(universeData).flat(), Object.values(planetData).flat());
        setNetwork(result);
        setNetworkFailed(false);
      })
      .catch(() => {
        if (!cancelled) {
          setNetwork(null);
          setNetworkFailed(true);
        }
      });
    return () => { cancelled = true; };
  }, [universeData, planetData]);

  return (
    <MapModeContext.Provider value={{
      activeMode,
      toggleMode,
      network, networkFailed: networkFailed || locationsFailed,
      gatewayData,
      candidateList,
      setGatewayData,
      setGatewayStrategy,
      setOriginById,
      getFtlDistance,
      addPlannedGateway,
      addDualRoute, 
      removePlannedGateway,
      resetSelection,   
      clearAllGateways, 
      calculate3DDistance,
      hoveredSystemId,
      setHoveredSystemId
    }}>
      {children}
    </MapModeContext.Provider>
  );
};

export const useMapMode = () => useContext(MapModeContext);