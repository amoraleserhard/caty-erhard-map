import type { Zone } from './model';

export type Path = number[][];
export const points = (path: Path) => path.map((p) => p.join(',')).join(' ');

// Clip in plate pixels. Keep disjoint carriageways separate, even when one
// polyline exits and re-enters the crop on the other side of a median.
export function localPaths(paths: Path[], box: Zone['bboxAerialPx'], margin: number) {
  const result: Path[] = [];
  for (const path of paths) {
    let run: Path = [];
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1];
      const dx = path[i][0] - x,
        dy = path[i][1] - y;
      let start = 0,
        end = 1;
      for (const [d, gap] of [
        [-dx, x - box.minX + margin],
        [dx, box.maxX + margin - x],
        [-dy, y - box.minY + margin],
        [dy, box.maxY + margin - y],
      ]) {
        if (d < 0) start = Math.max(start, gap / d);
        else if (d > 0) end = Math.min(end, gap / d);
        else if (gap < 0) end = -1;
      }
      if (end <= start) {
        run = [];
        continue;
      }
      if (!dx && !dy) continue;
      if (!run.length || start > 0) {
        run = [[x + dx * start, y + dy * start]];
        result.push(run);
      }
      run.push([x + dx * end, y + dy * end]);
      if (end < 1) run = [];
    }
  }
  return result
    .map((path) => {
      const lengths = path.slice(1).map(([x, y], i) => Math.hypot(x - path[i][0], y - path[i][1]));
      const total = lengths.reduce((a, b) => a + b, 0);
      return { path, lengths, total };
    })
    .sort((a, b) => b.total - a.total);
}

export function pen(
  { path, lengths, total }: ReturnType<typeof localPaths>[number],
  progress: number,
) {
  let offset = progress * total;
  for (const [i, length] of lengths.entries()) {
    if (offset <= length) {
      const [x, y] = path[i];
      return [
        x + ((path[i + 1][0] - x) * offset) / length,
        y + ((path[i + 1][1] - y) * offset) / length,
      ];
    }
    offset -= length;
  }
  return path[path.length - 1];
}

// Some boundary streets run outside the traced polygon. Fit the camera to
// the same crop used by the pen so even those streets remain in view.
export function deckGeometry(zone: Zone, list: { paths: Path[] }[]) {
  const box = zone.bboxAerialPx;
  let margin = 14;
  while (margin < 256 && list.some((c) => !localPaths(c.paths, box, margin).length)) {
    margin *= 2;
  }
  return {
    box: {
      minX: box.minX - margin,
      maxX: box.maxX + margin,
      minY: box.minY - margin,
      maxY: box.maxY + margin,
      width: box.width + 2 * margin,
      height: box.height + 2 * margin,
    },
    runs: list.map((c) => localPaths(c.paths, box, margin)),
  };
}

// Prefer a point on an interior carriageway. Boundary roads may only skirt
// the polygon, so retain the true midpoint of their longest local run.
export function streetAnchor(runs: ReturnType<typeof localPaths>, polygon: Path) {
  for (const run of runs) {
    for (const fraction of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
      const [x, y] = pen(run, fraction);
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [a, b] = polygon[i],
          [c, d] = polygon[j];
        if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
      }
      if (inside) return [x, y];
    }
  }
  return pen(runs[0], 0.5);
}
