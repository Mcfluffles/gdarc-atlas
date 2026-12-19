import { polygonContains } from 'd3';
import duchies from '../territories.json';

// Preferences in illustration coordinates, never a source of membership.
const anchors = {
  arclight: [[894, 143], [790, 0]],
  devoid: [[1157, -227], [1104, -311]],
  march: [[608, -105], [801, -192]]
};

export const captions = Object.entries(duchies).map(([key, duchy]) => ({
  key, duchy, text: duchy.name.replace(/^Duchy of /, '').replace(/^the /, 'The ')
}));

export function viewport(box, width, height, transform, inset = 0) {
  // SVG's default xMidYMid meet centres the viewBox in the available pane.
  const unit = Math.min(width / box.width, height / box.height);
  const scale = unit * transform.k;
  const x = width / 2 + unit * (transform.x - box.x - box.width / 2);
  const y = height / 2 + unit * (transform.y - box.y - box.height / 2);
  return {
    scale, left: (5 - x) / scale, right: (width - inset - 5 - x) / scale,
    top: (5 - y) / scale, bottom: (height - 5 - y) / scale
  };
}

export function bounds(x, y, halfWidth, halfHeight) {
  return { left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight };
}

const inside = (box, area) => box.left >= area.left && box.right <= area.right &&
  box.top >= area.top && box.bottom <= area.bottom;
const overlaps = (a, b) => a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;

// Clip the segment's parameter interval to the two axes of the footprint.
// This also catches concave notches that all four corner tests would miss.
export function crosses(box, { a, b }) {
  let low = 0, high = 1;
  for (const i of [0, 1]) {
    const min = i ? box.top : box.left;
    const max = i ? box.bottom : box.right;
    const delta = b[i] - a[i];
    if (!delta) {
      if (a[i] < min || a[i] > max) return false;
    } else {
      const from = (min - a[i]) / delta, to = (max - a[i]) / delta;
      low = Math.max(low, Math.min(from, to));
      high = Math.min(high, Math.max(from, to));
      if (low > high) return false;
    }
  }
  return true;
}

export function containsCaption(box, polygons, boundary) {
  const centre = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  return polygons.some(p => polygonContains(p, centre)) && !boundary.some(edge => crosses(box, edge));
}

export function labelRegions({ sectors, edges, frontier }) {
  const xs = frontier.map(p => p[0]), ys = frontier.map(p => p[1]);
  const extent = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  const regions = captions.map(({ key, text, duchy }) => {
    const polygons = sectors.filter(s => s.duchy === duchy).map(s => s.points);
    const boundary = edges.filter(e => e.kind !== 'sector' && e.owners.some(s => s.duchy === duchy));
    const candidates = anchors[key].flatMap(([x, y]) =>
      [[0, 0], [0, -5], [0, 5], [-7, 0], [7, 0]].map(([dx, dy]) => [x + dx, y + dy]));
    // Prefer a horizontal frontier segment facing open space. Use the
    // southern rim for Arclight and the northern rim for the other two.
    const direction = key === 'arclight' ? 1 : -1;
    const rim = boundary.filter(e => e.kind === 'frontier' && e.a[1] === e.b[1])
      .sort((a, b) => direction * (b.a[1] - a.a[1])).slice(0, 16);
    return { key, text, color: duchy.color, polygons, boundary, candidates, direction, rim };
  });
  return { regions, extent, frontier, frontierEdges: edges.filter(e => e.kind === 'frontier'),
    divisions: edges.filter(e => e.kind === 'sector') };
}

export function placeLabels(geometry, view, obstacles, widths, shield) {
  const { extent, frontier, regions, divisions } = geometry;
  const { scale } = view;
  if (!(scale > 0) || !overlaps(extent, view)) return [];
  const placed = [];
  const clear = box => inside(box, view) && !placed.some(label => overlaps(label.box, box)) &&
    !obstacles.boxes.some(other => overlaps(other, box)) && !obstacles.lanes.some(lane => crosses(box, lane));

  const span = (extent.right - extent.left) * scale;
  if (span < 270) {
    if (!frontier.some(([x, y]) => inside(bounds(x, y, 0, 0), view))) return [];
    // Keep the title wholly outside the realm, including the optional shield.
    const { left, right, top, bottom } = extent;
    const mid = (left + right) / 2;
    for (const format of shield ? ['shield', 'text', 'compact'] : ['text', 'compact']) {
      const mark = format === 'shield';
      const compact = format === 'compact';
      const textWidth = compact ? widths.compact : widths.realm;
      const w = (textWidth + (mark ? 42 : 0) + 10) / (2 * scale);
      const east = Math.min(view.right, right) - w - 1;
      const h = (compact ? 30 : 26) / scale, gap = 12 / scale;
      for (const [x, y] of [
        [right + gap + w, (top + bottom) / 2],
        [mid, top - gap - h], [east, top - gap - h],
        [mid, bottom + gap + h], [east, bottom + gap + h]
      ]) {
        const box = bounds(x, y, w, h);
        if (clear(box)) return [{ key: 'realm', x, y, box, mark, compact }];
      }
    }
    return [];
  }

  // At detail scale, individual systems and the original sector initials take over.
  if (span > 1.7 * (view.right - view.left) * scale || scale > 2.25) return [];
  for (const region of regions) {
    const { key, text, color, direction } = region;
    for (const size of [19, 17, 15, 14]) {
      const halfWidth = (widths[region.key] * size / 19 + 8) / (2 * scale);
      const halfHeight = (size + 5) / (2 * scale);
      const match = region.candidates.find(([x, y]) => {
        const box = bounds(x, y, halfWidth, halfHeight);
        return containsCaption(box, region.polygons, region.boundary) &&
          !divisions.some(e => crosses(box, e)) && clear(box);
      });
      if (match) {
        const [x, y] = match;
        placed.push({ key, text, color, x, y, size,
          box: bounds(x, y, halfWidth, halfHeight) });
        break;
      }
    }
    if (placed.some(d => d.key === key)) continue;

    // A short outward leader is safer than shrinking the text further.
    for (const edge of region.rim) {
      const x = (edge.a[0] + edge.b[0]) / 2;
      const y = edge.a[1] + direction * 29 / scale;
      const box = bounds(x, y, (widths[key] * 16 / 19 + 8) / (2 * scale), 11 / scale);
      const leader = bounds(x, y - direction * 20 / scale, 1 / scale, 9 / scale);
      if (!clear(box) || !clear(leader) || polygonContains(frontier, [x, y])) continue;
      if (geometry.divisions.some(e => crosses(box, e)) ||
          geometry.frontierEdges.some(e => crosses(box, e) || (e !== edge && crosses(leader, e)))) continue;
      placed.push({ key, text, color, x, y, size: 16, box, direction });
      break;
    }
  }
  return placed;
}

// Try short outward leaders along the lower and upper edges. Existing
// captions have priority, and a leader must point to visible, unclipped land.
export function placeSpecial(labels, entry, geometry, view, obstacles, width) {
  const { points, record } = entry;
  const { scale } = view;
  if (scale <= 0 || (geometry.extent.right - geometry.extent.left) * scale < 270) return;
  const clear = box => inside(box, view) &&
    !labels.some(d => overlaps(d.box, box)) &&
    !obstacles.boxes.some(other => overlaps(other, box)) &&
    !obstacles.lanes.some(edge => crosses(box, edge)) &&
    !geometry.frontierEdges.some(edge => crosses(box, edge)) &&
    !polygonContains(geometry.frontier, [box.left, box.top]);
  for (const direction of [1, -1]) {
    for (const t of [.5, .4, .6, .3, .7, .2, .8]) {
      for (const [i, a] of points.entries()) {
        const b = points[(i + 1) % points.length];
        if (Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0])) continue;
        const x = a[0] + (b[0] - a[0]) * t;
        const edgeY = a[1] + (b[1] - a[1]) * t;
        const y = edgeY + direction * 29 / scale;

        const leader = bounds(x, edgeY + direction * 9 / scale, 1 / scale, 9 / scale);
        if (!polygonContains(points, [x, edgeY - direction]) || !clear(leader)) continue;
        for (const offset of [0, 18, 34, 48, -18, -34, -48]) {
          if (Math.abs(offset) >= width / 2) continue;
          const box = bounds(x + offset / scale, y, (width + 9) / (2 * scale), 11 / scale);
          if (!clear(box)) continue;
          labels.push({ key: record.id, text: record.caption, color: record.classification === 'neighbour' ? '#99e9dc' : '#ffcf82', size: 15, direction, offset, x, y, box });
          return;
        }
      }
    }
  }
}
