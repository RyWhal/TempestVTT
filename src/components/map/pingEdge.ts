export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface EdgeArrow {
  x: number;
  y: number;
  /** Radians, 0 = pointing right, clockwise (screen coordinates). */
  angle: number;
}

/**
 * Where to draw an arrow for a ping that is outside the visible map area.
 * Returns null when the ping is on screen and needs no arrow.
 *
 * `visible` is the part of the board the player can actually see; `safe` is
 * the (smaller) box the arrow itself must stay inside so it never sits under
 * the toolbar or header.
 */
export function getEdgeArrow(
  point: { x: number; y: number },
  visible: Box,
  safe: Box,
  avoid: Box[] = []
): EdgeArrow | null {
  const isVisible =
    point.x >= visible.left && point.x <= visible.right && point.y >= visible.top && point.y <= visible.bottom;
  if (isVisible) return null;
  if (safe.right <= safe.left || safe.bottom <= safe.top) return null;
  let x = Math.min(safe.right, Math.max(safe.left, point.x));
  const y = Math.min(safe.bottom, Math.max(safe.top, point.y));
  // Slide sideways out from under floating controls (the zoom panel).
  for (const box of avoid) {
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
      x = Math.min(safe.right, box.right);
    }
  }
  return { x, y, angle: Math.atan2(point.y - y, point.x - x) };
}
