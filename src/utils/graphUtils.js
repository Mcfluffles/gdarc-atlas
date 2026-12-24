import * as d3 from 'd3';
import { find_path } from 'dijkstrajs';
import { colors } from '../config/config';
import { calculate3DDistance, getDistanceColor } from './distanceUtils';
import { MAP_MODES, GATEWAY_STRATEGIES } from '../contexts/MapModeContext';

export const findShortestPath = (graph, system1, system2) => {
  if (system1 === 'rect1' || system2 === 'rect1') {
    console.error('Invalid system selection for pathfinding:', system1, system2);
    return;
  }

  const graphNodes = {};
  graph.edges.forEach(edge => {
    if (!graphNodes[edge.start]) graphNodes[edge.start] = {};
    if (!graphNodes[edge.end]) graphNodes[edge.end] = {};
    graphNodes[edge.start][edge.end] = edge.distance;
    graphNodes[edge.end][edge.start] = edge.distance;
  });

  try {
    return find_path(graphNodes, system1, system2);
  } catch {
    return null;
  }
};

const lanes = svg => svg.selectAll('path[id^="path"]').filter(function() {
  return /^path-?[0-9a-f]{32}-[0-9a-f]{32}$/.test(this.id);
});

export const resetGraphState = (nextSelectedSystem, activeMode, gatewayData, universeData) => {
  const svg = d3.select('#map-container svg');

  if (activeMode === MAP_MODES.GATEWAY) {
      renderGatewayVisuals(svg, gatewayData, universeData);
      return;
  }

  svg.selectAll('rect').each(function() {
    const node = d3.select(this);
    const systemId = node.attr('id');
    
    if (systemId !== 'rect1'
      && systemId !== nextSelectedSystem
      && !node.classed('search-highlight')
      && !node.classed('cogc-overlay-rect')
      && !node.classed('data-overlay')
      ) {
      node
        .attr('fill', colors.resetSystemFill)
        .attr('fill-opacity', colors.resetSystemFillOpacity)
        .attr('stroke', colors.resetSystemStroke)
        .attr('stroke-width', colors.resetSystemStrokeWidth);

      const savedRx = node.attr('data-original-rx');
      const savedRy = node.attr('data-original-ry');
      
      if (savedRx !== null) node.attr('rx', savedRx === 'null' ? null : savedRx);
      if (savedRy !== null) node.attr('ry', savedRy === 'null' ? null : savedRy);
    }
  });

  // The illustration assigns IDs to jump lanes. Political paths have none.
  lanes(svg).each(function() {
    d3.select(this)
      .attr('stroke', colors.resetPathStroke)
      .attr('stroke-width', colors.resetPathStrokeWidth);
  });
};

export const renderGatewayVisuals = (svg, gatewayData, universeData) => {
    if (!universeData) return;

    const { originA, originB, strategy } = gatewayData;

    const getDualColor = (val, min, max) => {
        const t = (val - min) / (max - min); 
        if (t < 0.2) return colors.tol.green;
        if (t < 0.4) return colors.tol.teal;
        if (t < 0.6) return colors.tol.sand;
        if (t < 0.8) return colors.tol.rose;
        return colors.tol.wine;
    };

    let minTotal = Infinity;
    if (strategy === GATEWAY_STRATEGIES.DUAL && originA && originB) {
        Object.values(universeData).forEach(sysArr => {
            const sys = sysArr[0];
            const d = calculate3DDistance(originA, sys) + calculate3DDistance(originB, sys);
            if (d < minTotal) minTotal = d;
        });
    }

    svg.selectAll('rect').each(function() {
        const node = d3.select(this);
        const systemId = node.attr('id');
        if (systemId === 'rect1') return;

        const systemData = universeData[systemId] ? universeData[systemId][0] : null;
        if (!systemData) return;

        if (node.attr('data-original-ry') == null) {
            const rx = node.attr('rx');
            const ry = node.attr('ry');
            node.attr('data-original-rx', rx === null ? 'null' : rx);
            node.attr('data-original-ry', ry === null ? 'null' : ry);
        }

        let fill = colors.resetSystemFill;
        let stroke = colors.resetSystemStroke;
        let strokeWidth = colors.resetSystemStrokeWidth;
        
        const storedRx = node.attr('data-original-rx');
        const storedRy = node.attr('data-original-ry');
        let rx = storedRx === 'null' ? null : storedRx;
        let ry = storedRy === 'null' ? null : storedRy;

        if (strategy === GATEWAY_STRATEGIES.SINGLE) {
            if (originA) {
                if (systemId === originA.SystemId) {
                    fill = colors.systemFill; 
                    ry = 4; rx = 4; strokeWidth = "2px";
                } else {
                    const dist = calculate3DDistance(originA, systemData);
                    fill = getDistanceColor(dist);
                }
            }
        }
        else if (strategy === GATEWAY_STRATEGIES.DUAL) {
            if (originA && systemId === originA.SystemId) {
                fill = colors.systemFill;
                ry = 4; rx = 4; strokeWidth = "2px";
            } else if (originB && systemId === originB.SystemId) {
                fill = colors.systemFill;
                ry = 4; rx = 4; strokeWidth = "2px";
            } else if (originA && originB) {
                const dist = calculate3DDistance(originA, systemData) + calculate3DDistance(originB, systemData);
                fill = getDualColor(dist, minTotal, minTotal * 1.5);
            }
        }

        node.attr('fill', fill)
            .attr('stroke', stroke)
            .attr('stroke-width', strokeWidth)
            .attr('rx', rx)
            .attr('ry', ry);
    });
};

// Only ordinary legs own lane strokes. A crossing can share both endpoints with a lane.
export function highlightPath(systems, legs) {
  const svg = d3.select('#map-container svg');
  const ids = new Set();
  for (const { from, to, pair } of legs) {
    if (pair) continue;
    ids.add('path' + from + '-' + to);
    ids.add('path' + to + '-' + from);
  }
  lanes(svg).filter(function() { return ids.has(this.id.replace('path-', 'path')); })
    .attr('stroke', colors.pathStroke)
    .attr('stroke-width', colors.pathStrokeWidth);
  for (const system of systems) {
    const node = svg.select('#' + CSS.escape(system));
    if (!node.empty() && !node.classed('search-highlight')) {
      node.attr('fill', colors.systemFill).attr('stroke', colors.systemStroke);
      if (system === systems[0] || system === systems.at(-1)) node.attr('stroke-width', colors.systemStrokeWidth);
    }
  }
}
