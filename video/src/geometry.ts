import type { Zone } from './model';

export type Path = number[][];
export const points = (path: Path) => path.map((p) => p.join(',')).join(' ');

// Crop each segment to the local map, so the pen never spends a cue off screen
// following a long avenue from the other side of the municipality.
export function localPath(path: Path, box: Zone['bboxPx']) {
  const result: Path = [];
  const margin = 28;
  let previous = 0;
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
    if (end <= start) continue;
    if (!result.length) result.push([x + dx * start, y + dy * start]);
    // Keep the original bends if a road briefly leaves the margin then returns.
    if (previous && i > previous + 1) result.push(...path.slice(previous, i));
    else if (previous && end > start && start > 0) result.push(path[i - 1]);
    result.push([x + dx * end, y + dy * end]);
    previous = i;
  }
  if (result.length < 2) throw new Error('Trazo fuera de la zona');
  return result;
}

export function pen(path: Path, progress: number) {
  const lengths = path.slice(1).map(([x, y], i) => Math.hypot(x - path[i][0], y - path[i][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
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
