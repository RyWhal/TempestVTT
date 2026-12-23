import type { DrawingRegion } from '../../types';

interface Point { x: number; y: number }

/** The smallest reach of the eraser, and the size of the ring that shows it. */
export const ERASER_RADIUS = 24;

const distanceToSegment = (p: Point, v: Point, w: Point) => {
  const lengthSquared = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
  if (lengthSquared === 0) return Math.hypot(p.x - v.x, p.y - v.y);
  const t = Math.max(0, Math.min(1, ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / lengthSquared));
  return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
};

const isWithinReach = (region: DrawingRegion, point: Point): boolean => {
  const { points } = region;
  if (!points || points.length === 0) return false;
  const reach = Math.max(ERASER_RADIUS, (region.strokeWidth || 3) * 4);

  if (region.shape === 'emoji') {
    const half = Math.max(20, region.strokeWidth * 8 * (region.emojiScale ?? 1)) / 2 + reach;
    return Math.abs(point.x - points[0].x) <= half && Math.abs(point.y - points[0].y) <= half;
  }
  if (points.length === 1) return Math.hypot(point.x - points[0].x, point.y - points[0].y) <= reach;

  if (region.shape === 'free' || region.shape === 'line') {
    return points.slice(1).some((end, index) => distanceToSegment(point, points[index], end) <= reach);
  }

  // Squares, circles and triangles are stored as the two corners of the drag
  // and drawn as an outline. Test the outline's box, not the unseen diagonal.
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const width = Math.max(...points.map((p) => p.x)) - minX;
  const height = Math.max(...points.map((p) => p.y)) - minY;
  const size = Math.max(width, height);
  const center = region.shape === 'square'
    ? { x: minX + size / 2, y: minY + size / 2 }
    : { x: minX + width / 2, y: minY + height / 2 };
  const dx = Math.abs(point.x - center.x);
  const dy = Math.abs(point.y - center.y);
  const distance = region.shape === 'square' ? Math.max(dx, dy) : Math.hypot(dx, dy);
  // A triangle's sides run closer to its centre than its corners do.
  const inner = region.shape === 'square' || region.shape === 'circle' ? size / 2 : size / 4;
  return distance <= size / 2 + reach && distance >= inner - reach;
};

/** The topmost drawing the eraser touches at a point. */
export const findDrawingAt = (drawings: DrawingRegion[], point: Point): DrawingRegion | null => {
  for (let index = drawings.length - 1; index >= 0; index -= 1) {
    if (isWithinReach(drawings[index], point)) return drawings[index];
  }
  return null;
};
