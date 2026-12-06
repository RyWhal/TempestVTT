import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { shouldReduceMotion } from '../../stores/motionStore';

const GLIDE_MS = 220;

interface PositionedNode {
  x: () => number;
  y: () => number;
  position: (position: { x: number; y: number }) => unknown;
  isDragging?: () => boolean;
}

const isPositionedNode = (node: unknown): node is PositionedNode =>
  typeof (node as PositionedNode | null)?.position === 'function' &&
  typeof (node as PositionedNode | null)?.x === 'function';

/**
 * Owns a Konva node's position so that a move made elsewhere (another player
 * dragging a token) glides to its new spot instead of teleporting.
 *
 * The glide always starts from where the node is drawn right now, so:
 * - a token this player just dropped is already at its target and does not move;
 * - a second update mid-glide continues smoothly from the current spot.
 *
 * Pass `glide: false` for positions that follow the pointer (a label tracking
 * a live drag); those must not lag behind.
 */
export function useGlidePosition(
  nodeRef: RefObject<unknown>,
  x: number,
  y: number,
  { glide = true }: { glide?: boolean } = {}
) {
  const frame = useRef<number | null>(null);
  const placedNode = useRef<PositionedNode | null>(null);
  const target = useRef<{ x: number; y: number } | null>(null);

  const stopGlide = useCallback(() => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  }, []);

  // Runs after every render: the node can be replaced (a hidden token being
  // revealed) without the coordinates changing, and must still be placed.
  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (!isPositionedNode(node)) {
      placedNode.current = null;
      return;
    }
    const isFirstPlacement = placedNode.current !== node;
    const previous = target.current;
    if (!isFirstPlacement && previous && previous.x === x && previous.y === y) return;
    placedNode.current = node;
    target.current = { x, y };
    stopGlide();
    // Never fight the pointer: the drag decides where the token is.
    if (!isFirstPlacement && node.isDragging?.()) return;

    const from = { x: node.x(), y: node.y() };
    const distance = Math.hypot(x - from.x, y - from.y);
    if (isFirstPlacement || !glide || distance < 1 || shouldReduceMotion()) {
      node.position({ x, y });
      return;
    }

    const startedAt = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / GLIDE_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      node.position({
        x: from.x + (x - from.x) * eased,
        y: from.y + (y - from.y) * eased,
      });
      frame.current = progress < 1 ? requestAnimationFrame(step) : null;
    };
    frame.current = requestAnimationFrame(step);
  });

  useLayoutEffect(() => stopGlide, [stopGlide]);

  return stopGlide;
}
