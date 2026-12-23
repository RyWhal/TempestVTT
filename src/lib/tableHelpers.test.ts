/* @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanConditions, conditionGlyph, MAX_CONDITIONS } from './conditions';
import { reconcileDrawings, markDrawingsAdded, markDrawingsErased } from './drawingSync';
import { coveredFog, revealedFog } from './fog';
import { isTypingTarget } from './keyboard';
import { formatNPCHp, readHpEntry, trackedHp } from './npcHp';
import { inviteCodeFromHash, inviteLink } from './sessionCode';
import { simplifyStroke } from './strokes';
import { findOpenSpot, nextTokenName } from './tokenSpawn';
import { turnAfter, turnOrder } from './turnOrder';
import { useUndoStore } from '../stores/undoStore';
import { cellsBetween } from '../components/map/effectPainter';
import { findDrawingAt } from '../components/map/drawingHitTest';
import { placeCard } from '../components/map/cardPlacement';
import type { DrawingRegion, InitiativeEntry } from '../types';

const entry = (id: string, over: Partial<InitiativeEntry> = {}) =>
  ({ id, sourceType: 'player', phase: 'fast', total: 0, visibility: 'public', ...over }) as InitiativeEntry;
const ids = (items: Array<{ id: string }>) => items.map(({ id }) => id).join('');
const line = (id: string, y = 0) => ({
  id, shape: 'free', points: [{ x: 0, y }, { x: 100, y }], strokeWidth: 4, color: '#fff', filled: false,
}) as unknown as DrawingRegion;

describe('turn order', () => {
  const fight = [
    entry('d', { phase: 'slow', sourceType: 'npc' }), entry('c', { phase: 'slow' }),
    entry('b', { sourceType: 'npc' }), entry('a'),
  ];
  it('runs fast PCs, fast NPCs, slow PCs, slow NPCs', () => expect(ids(turnOrder(fight, true))).toBe('abcd'));
  it('runs highest total first without phases', () =>
    expect(ids(turnOrder([entry('a', { total: 3 }), entry('b', { total: 18 }), entry('c', { total: 9 })], false))).toBe('bca'));
  it('starts at the top, moves on, and counts a new round', () => {
    const order = turnOrder(fight, true);
    expect(turnAfter(order, null)).toEqual({ entryId: 'a', round: 1 });
    expect(turnAfter(order, { entryId: 'a', round: 1 })).toEqual({ entryId: 'b', round: 1 });
    expect(turnAfter(order, { entryId: 'd', round: 1 })).toEqual({ entryId: 'a', round: 2 });
    expect(turnAfter([], { entryId: 'a', round: 1 })).toBeNull();
  });
});

describe('token spots and names', () => {
  it('keeps an open spot and steps aside from a taken one', () => {
    expect(findOpenSpot({ x: 100, y: 100 }, [], 50)).toEqual({ x: 100, y: 100 });
    const next = findOpenSpot({ x: 100, y: 100 }, [{ x: 100, y: 100 }], 50);
    expect(Math.hypot(next.x - 100, next.y - 100)).toBe(50);
  });
  it('never stacks a crowd and stays on the map', () => {
    const placed: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 20; i += 1) placed.push(findOpenSpot({ x: 0, y: 0 }, placed, 50, { width: 500, height: 500 }));
    expect(new Set(placed.map(({ x, y }) => `${x},${y}`)).size).toBe(20);
    expect(placed.every(({ x, y }) => x >= 0 && y >= 0 && x <= 450 && y <= 450)).toBe(true);
  });
  it('numbers copies without reusing a number', () => {
    expect(nextTokenName('Archer', [])).toBe('Archer');
    expect(nextTokenName('Archer', ['Archer'])).toBe('Archer-2');
    expect(nextTokenName('Archer', ['Archer', 'Archer-7', 'Archery Target'])).toBe('Archer-8');
  });
});

describe('hit points', () => {
  it('sets a number and adjusts with a sign', () => {
    expect(readHpEntry('12', 30)).toBe(12);
    expect(readHpEntry('-7', 30)).toBe(23);
    expect(readHpEntry('+5', 30)).toBe(35);
    expect(readHpEntry('-99', 30)).toBe(0);
    expect(readHpEntry('lots', 30)).toBeNull();
  });
  it('knows tracked HP from plain notes', () => {
    expect(trackedHp(formatNPCHp(4, 9, 'angry'))).toEqual({ hp: 4, maxHp: 9 });
    expect(trackedHp('guards the door')).toBeNull();
    expect(trackedHp('{not json}')).toBeNull();
  });
});

it('cleans conditions from other clients', () => {
  expect(cleanConditions([' Prone ', 'prone', '', 7, 'Blessed'])).toEqual(['Prone', 'Blessed']);
  expect(cleanConditions(Array.from({ length: 50 }, (_, i) => `c${i}`))).toHaveLength(MAX_CONDITIONS);
  expect(cleanConditions('Prone')).toEqual([]);
  expect(conditionGlyph('blessed')).toBe('B');
});

describe('drawings', () => {
  it('keeps this player\'s edits when an older list arrives', () => {
    markDrawingsAdded(['mine']);
    markDrawingsErased(['gone']);
    expect(ids(reconcileDrawings([line('mine'), line('stale')], [line('x'), line('gone')]))).toBe('xmine');
  });
  it('lets go of a drawing whose save failed', () => {
    markDrawingsAdded(['failed'])(false);
    expect(reconcileDrawings([line('failed')], [])).toEqual([]);
  });
  it('erases the topmost line under the pointer', () => {
    expect(findDrawingAt([line('under'), line('over')], { x: 50, y: 3 })?.id).toBe('over');
    expect(findDrawingAt([line('a')], { x: 50, y: 300 })).toBeNull();
  });
  it('drops points a straight stroke does not need and keeps corners', () => {
    const straight = Array.from({ length: 50 }, (_, x) => ({ x, y: 0 }));
    expect(simplifyStroke(straight, 0.6)).toHaveLength(2);
    expect(simplifyStroke([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 0.6)).toHaveLength(3);
  });
});

it('paints every square a fast drag passed over', () => {
  const cells = cellsBetween({ x: 0, y: 0 }, { x: 5, y: 3 });
  expect(cells).toHaveLength(6);
  cells.slice(1).forEach((cell, i) => {
    expect(Math.abs(cell.x - cells[i].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(cell.y - cells[i].y)).toBeLessThanOrEqual(1);
  });
  expect(cellsBetween({ x: 2, y: 2 }, { x: 2, y: 2 })).toEqual([{ x: 2, y: 2 }]);
});

it('reveals and covers a map from either starting state', () => {
  const map = { width: 10, height: 20, fogDefaultState: 'fogged' as const };
  expect(revealedFog(map)[0].type).toBe('reveal');
  expect(coveredFog(map)).toEqual([]);
  expect(revealedFog({ ...map, fogDefaultState: 'revealed' })).toEqual([]);
  expect(coveredFog({ ...map, fogDefaultState: 'revealed' })[0].type).toBe('hide');
});

it('keeps a token card on screen wherever the token is', () => {
  const card = { width: 280, height: 400 };
  const stage = { width: 1024, height: 768 };
  for (const left of [-50, 0, 500, 1000]) {
    for (const top of [-50, 0, 380, 740]) {
      const spot = placeCard({ left, top, size: 40 }, card, stage);
      expect(spot.left).toBeGreaterThanOrEqual(0);
      expect(spot.top).toBeGreaterThanOrEqual(60);
      expect(spot.left + card.width).toBeLessThanOrEqual(stage.width);
      expect(spot.top + card.height).toBeLessThanOrEqual(stage.height);
    }
  }
});

it('reads its own invite links and nothing else', () => {
  const link = inviteLink('https://example.com', 'ABCD-2345');
  expect(inviteCodeFromHash(new URL(link).hash)).toBe('ABCD-2345');
  expect(new URL(link).search).not.toContain('ABCD');
  expect(inviteCodeFromHash('#section')).toBeNull();
  expect(inviteCodeFromHash('')).toBeNull();
});

it('leaves shortcuts alone while someone is typing', () => {
  const box = Object.assign(document.createElement('input'), { type: 'checkbox' });
  expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
  expect(isTypingTarget(document.createElement('input'))).toBe(true);
  expect(isTypingTarget(box)).toBe(false);
  expect(isTypingTarget(document.body)).toBe(false);
});

describe('undo', () => {
  beforeEach(() => useUndoStore.getState().clear());
  it('takes back the newest change first and reports a failure', async () => {
    const first = vi.fn().mockResolvedValue({ success: true });
    useUndoStore.getState().push({ label: 'move', run: first });
    useUndoStore.getState().push({ label: 'fog stroke', run: async () => ({ success: false, error: 'offline' }) });
    expect(await useUndoStore.getState().undo()).toEqual({ success: false, error: 'offline', label: 'fog stroke' });
    expect(first).not.toHaveBeenCalled();
    expect(await useUndoStore.getState().undo()).toEqual({ success: true, label: 'move' });
    expect(await useUndoStore.getState().undo()).toBeNull();
  });
  it('undoes each change once, even when pressed twice quickly', async () => {
    const run = vi.fn().mockResolvedValue({ success: true });
    useUndoStore.getState().push({ label: 'move', run });
    await Promise.all([useUndoStore.getState().undo(), useUndoStore.getState().undo()]);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
