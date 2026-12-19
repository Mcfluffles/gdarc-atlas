import { useId, useLayoutEffect } from 'react';
import { zoomTransform } from 'd3';

export const symbols = {
  neighbour: { color: '#77d6c7', description: 'solid teal outline and light tint' },
  claim: { color: '#ffb347', dash: '10 5', angle: 35, description: 'long amber dashes and diagonal hatch' },
  dependency: { color: '#97ded2', dash: '9 4 2 4', angle: 0, description: 'dash-dot perimeter and vertical stripes' },
  special: { color: '#dfb6fa', dash: '2 4', angle: 90, description: 'dotted perimeter and horizontal stripes' }
};

const closed = points => 'M' + points.join('L') + 'Z';

// One even-odd hole in map coordinates, independent of visible political lines.
export function outsideFrontier(frontier, points) {
  const all = frontier.concat(points);
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const x = Math.min(...xs) - 50, y = Math.min(...ys) - 50;
  return 'M' + x + ',' + y + 'H' + (Math.max(...xs) + 50) + 'V' + (Math.max(...ys) + 50) +
    'H' + x + 'Z' + closed(frontier.slice(0, -1));
}

export default function SpecialMap({ mapRef, entry, frontier, shading, borders, showBase, showClaim }) {
  const prefix = useId().replace(/:/g, '');
  useLayoutEffect(() => {
    const { points, record } = entry;
    if (!points || (!showBase && !showClaim) || (!shading && !borders)) return;
    const { g, svg, zoom } = mapRef.current;
    const layer = g.insert('g', '.political-map, text[id^="text_sector-"]')
      .attr('class', 'special-map').attr('pointer-events', 'none').attr('aria-hidden', true);
    const defs = layer.append('defs');
    const clip = prefix + '-outside', hatch = prefix + '-hatch';
    defs.append('clipPath').attr('id', clip).append('path')
      .attr('clip-rule', 'evenodd').attr('d', outsideFrontier(frontier, points));
    function draw(type) {
      const { color, dash } = symbols[type];
      const path = layer.append('path').attr('class', 'atlas-' + type)
        .attr('d', closed(points)).attr('fill', 'none').attr('clip-path', 'url(#' + clip + ')');
      if (borders) path.attr('stroke', color).attr('stroke-width', dash ? 2 : 1.6)
        .attr('stroke-dasharray', dash).attr('vector-effect', 'non-scaling-stroke');
      return path;
    }
    const base = showBase && draw(record.classification);
    if (base && shading && record.classification === 'neighbour') {
      base.attr('fill', symbols.neighbour.color).attr('fill-opacity', .14);
    }
    const shape = showClaim ? draw('claim') : base;
    let resize;
    if (shading && (showClaim || record.classification !== 'neighbour')) {
      const { angle, color } = symbols[showClaim ? 'claim' : record.classification];
      const pattern = defs.append('pattern').attr('id', hatch).attr('patternUnits', 'userSpaceOnUse')
        .attr('width', 10).attr('height', 10);
      pattern.append('path').attr('d', 'M5 0V10').attr('stroke', color)
        .attr('stroke-opacity', .52).attr('stroke-width', 1.35);
      shape.attr('fill', 'url(#' + hatch + ')');
      const node = svg.node();
      const adjust = () => {
        const { width, height } = node.getBoundingClientRect();
        const box = node.viewBox.baseVal;
        const scale = zoomTransform(node).k * Math.min(width / box.width, height / box.height);
        if (scale > 0) pattern.attr('patternTransform', 'rotate(' + angle + ') scale(' + 1 / scale + ')');
      };
      adjust();
      zoom.on('zoom.' + prefix, adjust);
      if (typeof ResizeObserver !== 'undefined') {
        resize = new ResizeObserver(adjust);
        resize.observe(node);
      }
    }
    return () => {
      zoom.on('zoom.' + prefix, null);
      resize?.disconnect();
      layer.remove();
    };
  }, [prefix, entry, frontier, shading, borders, mapRef, showBase, showClaim]);
  return null;
}
