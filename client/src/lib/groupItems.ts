import type { Item } from "../types";

export interface Group {
  id: string; // member ids joined with "-" (ascending): the same members always give the same id
  lat: number; // centroid
  lng: number;
  items: Item[]; // sorted by id
}

/** Two found locations closer than this many screen pixels (at the current zoom) are drawn as one marker. */
export const CLUSTER_RADIUS_PX = 40;

// Web Mercator (what OpenStreetMap tiles use): world size in pixels is 256 * 2^zoom.
function project(lat: number, lng: number, zoom: number): [number, number] {
  const scale = 256 * 2 ** zoom;
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  return [((lng + 180) / 360) * scale, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale];
}

/**
 * Groups items whose markers would be closer than `radiusPx` on screen at `zoom`.
 * Zooming in separates groups, zooming out merges them. Items are linked transitively (A near B and B near C
 * give one group), so the result does not depend on the input order.
 * Items without a usable location are skipped and an item id is only listed once.
 * Uses a grid with one cell per radius, so about n work instead of comparing every pair.
 */
export function groupItems(items: Item[], zoom: number, radiusPx: number = CLUSTER_RADIUS_PX): Group[] {
  const seen = new Set<number>();
  const list: Item[] = [];
  for (const item of items) {
    if (!Number.isFinite(item.foundLat) || !Number.isFinite(item.foundLng) || seen.has(item.id)) continue;
    seen.add(item.id);
    list.push(item);
  }
  const pts = list.map((i) => project(i.foundLat, i.foundLng, zoom));

  // union-find
  const parent = list.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const cells = new Map<string, number[]>();
  const cellOf = (i: number) => [Math.floor(pts[i][0] / radiusPx), Math.floor(pts[i][1] / radiusPx)];
  const r2 = radiusPx * radiusPx;
  list.forEach((_, i) => {
    const [cx, cy] = cellOf(i);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const ex = pts[i][0] - pts[j][0];
          const ey = pts[i][1] - pts[j][1];
          if (ex * ex + ey * ey <= r2) union(i, j);
        }
      }
    }
    const key = `${cx},${cy}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  });

  const byRoot = new Map<number, Item[]>();
  list.forEach((item, i) => {
    const root = find(i);
    const members = byRoot.get(root);
    if (members) members.push(item);
    else byRoot.set(root, [item]);
  });
  return [...byRoot.values()]
    .map((members) => {
      const sorted = [...members].sort((a, b) => a.id - b.id);
      return {
        id: sorted.map((i) => i.id).join("-"),
        lat: sorted.reduce((s, i) => s + i.foundLat, 0) / sorted.length,
        lng: sorted.reduce((s, i) => s + i.foundLng, 0) / sorted.length,
        items: sorted,
      };
    })
    .sort((a, b) => a.items[0].id - b.items[0].id);
}
