// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMotionStore } from '../../stores/motionStore';
import { useGlidePosition } from './useGlidePosition';

function fakeNode(x = 0, y = 0) {
  const state = { x, y, dragging: false };
  return {
    state,
    x: () => state.x,
    y: () => state.y,
    position: (next: { x: number; y: number }) => { state.x = next.x; state.y = next.y; },
    isDragging: () => state.dragging,
  };
}

let frames: FrameRequestCallback[] = [];
let now = 0;
const runFrames = (elapsed: number) => {
  now += elapsed;
  const due = frames;
  frames = [];
  due.forEach((frame) => frame(now));
};

beforeEach(() => {
  frames = [];
  now = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  useMotionStore.setState({ reduceMotion: false });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const setup = (node: ReturnType<typeof fakeNode>, x: number, y: number, glide = true) =>
  renderHook(({ x, y, glide }) => useGlidePosition({ current: node }, x, y, { glide }), {
    initialProps: { x, y, glide },
  });

describe('token glide', () => {
  it('places a token immediately when it first appears', () => {
    const node = fakeNode();
    setup(node, 100, 50);
    expect(node.state).toMatchObject({ x: 100, y: 50 });
    expect(frames).toHaveLength(0);
  });

  it('glides to a position set by someone else and lands exactly on it', () => {
    const node = fakeNode();
    const hook = setup(node, 100, 50);
    hook.rerender({ x: 300, y: 50, glide: true });
    expect(node.state.x).toBe(100);
    runFrames(100);
    expect(node.state.x).toBeGreaterThan(100);
    expect(node.state.x).toBeLessThan(300);
    runFrames(500);
    expect(node.state).toMatchObject({ x: 300, y: 50 });
    expect(frames).toHaveLength(0);
  });

  it('does not move a token the player just dropped there, or one in their hand', () => {
    const node = fakeNode();
    const hook = setup(node, 100, 50);
    // Konva already moved the node during the drag; the saved position matches it.
    node.position({ x: 240, y: 90 });
    hook.rerender({ x: 240, y: 90, glide: true });
    expect(frames).toHaveLength(0);

    node.state.dragging = true;
    hook.rerender({ x: 10, y: 10, glide: true });
    expect(frames).toHaveLength(0);
    expect(node.state).toMatchObject({ x: 240, y: 90 });
  });

  it('snaps instead of gliding when reduce motion is on or the position follows a drag', () => {
    const node = fakeNode();
    const hook = setup(node, 100, 50);
    useMotionStore.setState({ reduceMotion: true });
    hook.rerender({ x: 300, y: 50, glide: true });
    expect(node.state.x).toBe(300);
    useMotionStore.setState({ reduceMotion: false });
    hook.rerender({ x: 400, y: 50, glide: false });
    expect(node.state.x).toBe(400);
    expect(frames).toHaveLength(0);
  });
});
