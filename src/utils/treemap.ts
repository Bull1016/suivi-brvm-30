/** Rectangle of one item, in the unit of the given area. */
export interface TreemapCell<T> {
  item: T;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Squarified treemap: areas proportional to `size`, cells as square as possible. Items
 * without a positive size are left out; the caller must say so.
 */
export function squarify<T>(items: readonly T[], size: (item: T) => number, width: number, height: number): TreemapCell<T>[] {
  const sorted = items.filter((item) => size(item) > 0).sort((a, b) => size(b) - size(a));
  const total = sorted.reduce((sum, item) => sum + size(item), 0);
  if (total === 0 || width <= 0 || height <= 0) return [];
  const scale = (width * height) / total;
  const cells: TreemapCell<T>[] = [];
  let [x, y, w, h] = [0, 0, width, height];

  /** Worst aspect ratio of a row of areas laid along `side`. */
  const worst = (areas: number[], side: number) => {
    const sum = areas.reduce((a, b) => a + b, 0);
    return Math.max(...areas.map((area) => Math.max((side * side * area) / (sum * sum), (sum * sum) / (side * side * area))));
  };

  for (let i = 0; i < sorted.length; ) {
    const side = Math.min(w, h);
    const row = [size(sorted[i]) * scale];
    while (i + row.length < sorted.length) {
      const next = size(sorted[i + row.length]) * scale;
      if (worst([...row, next], side) > worst(row, side)) break;
      row.push(next);
    }
    const thickness = row.reduce((a, b) => a + b, 0) / side;
    let offset = 0;
    row.forEach((area, k) => {
      const length = area / thickness;
      cells.push(
        w >= h
          ? { item: sorted[i + k], x, y: y + offset, width: thickness, height: length }
          : { item: sorted[i + k], x: x + offset, y, width: length, height: thickness }
      );
      offset += length;
    });
    if (w >= h) [x, w] = [x + thickness, w - thickness];
    else [y, h] = [y + thickness, h - thickness];
    i += row.length;
  }
  return cells;
}
