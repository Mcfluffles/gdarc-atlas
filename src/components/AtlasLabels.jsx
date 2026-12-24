import { useLayoutEffect } from 'react';
import { select, zoomTransform } from 'd3';
import { useDataPoints } from '../contexts/DataPointContext';
import { bounds, captions, labelRegions, placeLabels, placeSpecial, viewport } from '../utils/atlasLabels';

function measureLabels(group, entries) {
  const probe = group.append('text');
  function measure(text, size) {
    probe.attr('font-size', size).text(text);
    return probe.node().getComputedTextLength?.() || size * .56 * text.length;
  }
  const widths = {
    realm: Math.max(measure('Grand Duchy of', 15), measure('Arclight', 21)),
    compact: Math.max(measure('Duchy of', 14), measure('Arclight', 17))
  };
  for (const { key, text } of captions) widths[key] = measure(text, 19);
  for (const { record } of entries) widths[record.id] = measure(record.caption, 15);
  probe.remove();
  return widths;
}

// Reserve all lanes, including unhighlighted ones, so selecting a route
// doesn't displace a caption. The source uses straight connectors.
function mapObstacles(g, members, names, bars) {
  const boxes = [], lanes = [], centres = new Map();
  g.selectAll('rect[id]:not(#rect1)').each(function() {
    const value = key => +this.getAttribute(key);
    const member = members.get(this.id);
    const x = member?.x ?? value('x') + value('width') / 2;
    const y = member?.y ?? value('y') + value('height') / 2;
    // The hover transition doubles each 15-unit star. The six-unit
    // system name begins five units below the original rectangle.
    const radius = Math.max(15, member?.radius || 0);
    centres.set(this.id, [x, y]);
    boxes.push(bounds(x, y, radius, radius));
    boxes.push(bounds(x, y + 16, (names[this.id] || '').length * 2.4 + 2, 5));
    if (bars) boxes.push(bounds(x + 15, y, 5, 9));
  });
  g.selectAll('path[id]').each(function() {
    const [from, to] = this.id.replace(/^path-?/, '').split('-');
    if (centres.has(from) && centres.has(to)) lanes.push({ a: centres.get(from), b: centres.get(to) });
  });
  return { boxes, lanes };
}

function draw(group, labels, scale, shield, widths) {
  const nodes = group.selectAll('g').data(labels, d => d.key).join('g')
    .attr('data-caption', d => d.key)
    .attr('transform', d => `translate(${d.x},${d.y}) scale(${1 / scale})`);
  nodes.each(function(d) {
    const node = select(this);
    const offset = d.mark ? 21 : d.offset || 0;
    const rows = d.key !== 'realm' ? [[d.text, d.size, 0, d.color]] : d.compact
      ? [['Grand', 14, -17, '#fff7e4'], ['Duchy of', 14, -1, '#fff7e4'], ['Arclight', 17, 17, '#efc572']]
      : [['Grand Duchy of', 15, -11, '#fff7e4'], ['Arclight', 21, 9, '#efc572']];
    node.selectAll('text').data(rows).join('text')
      .attr('x', offset).attr('y', row => row[2]).attr('fill', row => row[3])
      .attr('font-size', row => row[1]).text(row => row[0]);
    node.selectAll('line').data(d.direction ? [d.direction] : []).join('line')
      .attr('stroke', d.color).attr('y1', dir => -dir * 11).attr('y2', dir => -dir * 29);
    node.selectAll('image').data(d.mark ? [shield] : []).join(enter =>
      enter.append('image').attr('href', url => url).attr('width', 34).attr('height', 41)
        .attr('x', -(widths.realm + 42) / 2).attr('y', -20.5)
        .on('error', function() { this.remove(); })
    );
  });
}

const emptyNames = {};

export default function AtlasLabels({ mapRef, result, shield, showSpecial, onVisibility }) {
  const { systemNames = emptyNames, isOverlayVisible } = useDataPoints();
  useLayoutEffect(() => {
    const { g, svg, zoom } = mapRef.current;
    const node = svg.node();
    const sidebar = node.closest('.map-row')?.querySelector('.sidebar');
    const group = g.insert('g', 'path[id]').attr('class', 'atlas-labels')
      .attr('pointer-events', 'none').attr('aria-hidden', true);
    const geometry = labelRegions(result.borders);
    const entries = Array.from(result.special.entries.values()).filter(e => e.points);
    const widths = measureLabels(group, entries);
    const obstacles = mapObstacles(g, result.members, systemNames, isOverlayVisible);
    let frame, dirty = true;
    let extra = [], lastVisibility;
    function update() {
      frame = null;
      const { width, height, left, right, top } = node.getBoundingClientRect();
      const inset = sidebar ? Math.max(0, right - sidebar.getBoundingClientRect().left) : 0;
      const view = viewport(node.viewBox.baseVal, width, height, zoomTransform(node), inset);
      if (dirty) {
        extra = [];
        g.selectAll('.search-overlay-text, .gateway-bg-layer line').each(function() {
          const { x, y, width, height } = this.getBBox();
          extra.push(bounds(x + width / 2, y + height / 2, width / 2, height / 2));
        });
        dirty = false;
      }
      const occupied = { boxes: obstacles.boxes.concat(extra), lanes: obstacles.lanes };
      const handle = sidebar?.querySelector('.toggle-btn')?.getBoundingClientRect();
      if (handle) {
        const x = view.left + (handle.left - left - 5 + handle.width / 2) / view.scale;
        const y = view.top + (handle.top - top - 5 + handle.height / 2) / view.scale;
        occupied.boxes.push(bounds(x, y, handle.width / (2 * view.scale), handle.height / (2 * view.scale)));
      }
      const labels = placeLabels(geometry, view, occupied, widths, shield);
      if (showSpecial) {
        for (const entry of entries) placeSpecial(labels, entry, geometry, view, occupied, widths[entry.record.id]);
      }
      draw(group, labels, view.scale, shield, widths);
      const visible = labels.length > 0;
      if (visible !== lastVisibility) {
        lastVisibility = visible;
        onVisibility?.(visible);
      }
    }
    function schedule() {
      if (frame == null) frame = requestAnimationFrame(update);
    }
    const mutations = new MutationObserver(() => { dirty = true; schedule(); });
    mutations.observe(g.node(), { childList: true });
    const gateways = g.select('.gateway-bg-layer').node();
    if (gateways) mutations.observe(gateways, { childList: true, subtree: true });
    const resize = typeof ResizeObserver !== 'undefined' && new ResizeObserver(schedule);
    if (resize) {
      resize.observe(node);
      if (sidebar) resize.observe(sidebar);
    }
    zoom.on('zoom.atlasLabels', schedule);
    update();
    return () => {
      zoom.on('zoom.atlasLabels', null);
      mutations.disconnect();
      if (resize) resize.disconnect();
      if (frame != null) cancelAnimationFrame(frame);
      group.remove();
    };
  }, [mapRef, result, systemNames, isOverlayVisible, shield, showSpecial, onVisibility]);
  return null;
}
