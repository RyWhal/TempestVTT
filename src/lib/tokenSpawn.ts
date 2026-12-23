interface Point { x: number; y: number }

/**
 * The closest open spot to `wanted`, so tokens added in a row line up around
 * it instead of hiding under each other.
 */
export const findOpenSpot = (
  wanted: Point,
  taken: Point[],
  spacing: number,
  bounds?: { width: number; height: number }
): Point => {
  const step = Math.max(10, spacing);
  const isOpen = (spot: Point) =>
    (!bounds || (spot.x >= 0 && spot.y >= 0 && spot.x <= bounds.width - step && spot.y <= bounds.height - step)) &&
    taken.every((other) => Math.abs(other.x - spot.x) >= step * 0.9 || Math.abs(other.y - spot.y) >= step * 0.9);

  if (isOpen(wanted)) return wanted;
  for (let ring = 1; ring <= 12; ring += 1) {
    const spots: Point[] = [];
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (let dy = -ring; dy <= ring; dy += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        spots.push({ x: wanted.x + dx * step, y: wanted.y + dy * step });
      }
    }
    spots.sort((a, b) =>
      Math.hypot(a.x - wanted.x, a.y - wanted.y) - Math.hypot(b.x - wanted.x, b.y - wanted.y) || a.y - b.y || a.x - b.x);
    const open = spots.find(isOpen);
    if (open) return open;
  }
  return wanted;
};

/**
 * The first is "Archer", then "Archer-2", "Archer-3". A number is not used
 * again while a higher one is on the map, so nobody mistakes one for another.
 */
export const nextTokenName = (base: string, existing: string[]): string => {
  const stem = base.replace(/-\d+$/, '');
  const used = existing.flatMap((name) => {
    if (name === stem) return [1];
    const suffix = name.startsWith(`${stem}-`) ? name.slice(stem.length + 1) : '';
    return /^\d+$/.test(suffix) ? [Number(suffix)] : [];
  });
  return used.length === 0 ? base : `${stem}-${Math.max(...used) + 1}`;
};
