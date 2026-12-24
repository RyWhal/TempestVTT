import { describe, expect, it } from 'vitest';
import { getEdgeArrow } from './pingEdge';

const visible = { left: 0, top: 0, right: 1000, bottom: 600 };
const safe = { left: 80, top: 60, right: 980, bottom: 580 };

describe('getEdgeArrow', () => {
  it('needs no arrow for a ping that is on screen', () => {
    expect(getEdgeArrow({ x: 500, y: 300 }, visible, safe)).toBeNull();
    // On screen but outside the arrow's safe box (under the toolbar strip) is still visible.
    expect(getEdgeArrow({ x: 20, y: 20 }, visible, safe)).toBeNull();
  });

  it('pins the arrow to the nearest edge and points it at the ping', () => {
    const right = getEdgeArrow({ x: 1500, y: 300 }, visible, safe);
    expect(right).toEqual({ x: 980, y: 300, angle: 0 });

    const above = getEdgeArrow({ x: 500, y: -400 }, visible, safe);
    expect(above?.x).toBe(500);
    expect(above?.y).toBe(60);
    expect(above?.angle).toBeCloseTo(-Math.PI / 2);

    const corner = getEdgeArrow({ x: -300, y: 900 }, visible, safe);
    expect(corner?.x).toBe(80);
    expect(corner?.y).toBe(580);
    expect(corner?.angle).toBeGreaterThan(Math.PI / 2);
  });

  it('slides out from under floating controls instead of covering them', () => {
    const zoomPanel = { left: 0, top: 480, right: 220, bottom: 600 };
    const arrow = getEdgeArrow({ x: 150, y: 2000 }, visible, safe, [zoomPanel]);
    expect(arrow?.x).toBe(220);
    expect(arrow?.y).toBe(580);
    // Still points at the ping, now slightly back to the left.
    expect(arrow?.angle).toBeGreaterThan(Math.PI / 2);
    // Arrows elsewhere on the edge are untouched.
    expect(getEdgeArrow({ x: 700, y: 2000 }, visible, safe, [zoomPanel])?.x).toBe(700);
  });

  it('treats a ping hidden behind the open drawer as off screen', () => {
    const narrowed = { ...visible, right: 640 };
    const arrow = getEdgeArrow({ x: 800, y: 300 }, narrowed, { ...safe, right: 620 });
    expect(arrow).toEqual({ x: 620, y: 300, angle: 0 });
  });
});
