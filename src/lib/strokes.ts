interface Point { x: number; y: number }

const distanceToSegment = (point: Point, start: Point, end: Point) => {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
};

const round = ({ x, y }: Point): Point => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });

/**
 * Thin a freehand stroke to the points that shape it (Ramer-Douglas-Peucker)
 * and round them to a tenth of a pixel. Every fog or drawing save sends the
 * whole map's strokes to the database and from there to every player, so a
 * stroke recorded at pointer speed costs far more than it shows.
 */
export function simplifyStroke(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points.map(round);

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const pending: Array<[number, number]> = [[0, points.length - 1]];
  while (pending.length > 0) {
    const [first, last] = pending.pop()!;
    let farthest = -1;
    let farthestDistance = tolerance;
    for (let index = first + 1; index < last; index += 1) {
      const distance = distanceToSegment(points[index], points[first], points[last]);
      if (distance > farthestDistance) {
        farthest = index;
        farthestDistance = distance;
      }
    }
    if (farthest !== -1) {
      keep[farthest] = 1;
      pending.push([first, farthest], [farthest, last]);
    }
  }
  return points.filter((_, index) => keep[index] === 1).map(round);
}

/** Fog strokes are wide, so they can lose more detail than a pen line. */
export const fogStrokeTolerance = (brushSize: number) => Math.max(0.5, Math.min(4, brushSize * 0.03));
export const PEN_STROKE_TOLERANCE = 0.6;
