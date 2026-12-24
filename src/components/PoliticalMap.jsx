import { useLayoutEffect } from 'react';
import { zoomTransform } from 'd3';

const path = points => 'M' + points.join('L');
const closed = points => path(points) + 'Z';

export default function PoliticalMap({ mapRef, geometry, shading, borders, onDetail }) {
  useLayoutEffect(() => {
    if (!geometry || (!shading && !borders)) return;
    const { g, svg, zoom } = mapRef.current;
    const { sectors, frontier, ducal, sector } = geometry;
    const ids = new Set(sectors.map(s => s.id));
    const originals = g.selectAll('polygon').filter(function() { return ids.has(this.id); });
    originals.classed('atlas-replaced', true);

    // The source SVG has a single run of polygons followed by the native labels.
    const layer = g.insert('g', 'text[id^="text_sector-"]')
      .attr('class', 'political-map').attr('pointer-events', 'none').attr('aria-hidden', true);
    const perimeter = closed(frontier.slice(0, -1));
    layer.append('path').attr('class', 'atlas-ground').attr('d', perimeter);

    if (shading) {
      const fills = layer.append('g').attr('class', 'atlas-shading');
      // One compound path per duchy avoids antialiasing seams between its sectors.
      for (const duchy of new Set(sectors.map(s => s.duchy))) {
        const shapes = sectors.filter(s => s.duchy === duchy).map(s => closed(s.points));
        fills.append('path').attr('d', shapes.join('')).attr('fill', duchy.color);
      }
    }

    if (borders) {
      const lines = layer.append('g').attr('class', 'atlas-borders').attr('fill', 'none');
      const draw = (kind, d) => lines.append('path').attr('class', 'atlas-' + kind)
        .attr('vector-effect', 'non-scaling-stroke').attr('d', d);
      const fine = draw('sector', sector.map(path).join(''));
      draw('ducal', ducal.map(path).join(''));
      draw('frontier', perimeter);
      let shown;
      const detail = k => {
        if (shown === (k > 1.4)) return;
        shown = k > 1.4;
        fine.attr('display', shown ? null : 'none');
        onDetail?.(shown);
      };
      detail(zoomTransform(svg.node()).k);
      zoom.on('zoom.borders', event => detail(event.transform.k));
    }

    return () => {
      zoom.on('zoom.borders', null);
      layer.remove();
      originals.classed('atlas-replaced', false);
    };
  }, [mapRef, geometry, shading, borders, onDetail]);

  return null;
}
