/* @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapCanvas } from './MapCanvas';
import { useMapStore } from '../../stores/mapStore';
import { useSessionStore } from '../../stores/sessionStore';
import type { Character, DrawingRegion, Map, NPCInstance, Session } from '../../types';
import type { TokenProps } from './Token';

const mocks = vi.hoisted(() => ({
  erase: vi.fn().mockResolvedValue({ success: true }), update: vi.fn(), toast: vi.fn(),
  fog: vi.fn().mockResolvedValue({ success: true }), interaction: undefined as boolean | undefined,
  pointer: { x: 20, y: 20 },
  stageProps: {} as Record<string, (event: unknown) => void>,
  characters: [] as Character[], npcs: [] as NPCInstance[],
  tokens: [] as TokenProps[], opacity: undefined as number | undefined,
}));
vi.mock('react-konva', () => ({
  Stage: React.forwardRef((props: { children: React.ReactNode }, ref) => {
    React.useImperativeHandle(ref, () => ({ getPointerPosition: () => mocks.pointer }));
    mocks.stageProps = props as unknown as typeof mocks.stageProps;
    return <>{props.children}</>;
  }),
  Layer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Group: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Image: () => null, Rect: () => null, Line: () => null, Circle: React.forwardRef(() => null), Text: () => null, Wedge: () => null,
}));
vi.mock('use-image', () => ({ default: () => [null] }));
vi.mock('./TokenPopover', () => ({ TokenPopover: () => null }));
vi.mock('./DrawingLayer', () => ({ DrawingLayer: () => null }));
vi.mock('../../hooks/useCharacters', () => ({ useCharacters: () => ({ characters: mocks.characters, moveCharacterPosition: vi.fn() }) }));
vi.mock('../../hooks/useNPCs', () => ({ useNPCs: () => ({ currentMapNPCs: mocks.npcs }) }));
vi.mock('./TokenLayer', () => ({ TokenLayer: ({ tokens, nameOpacity, interactionEnabled }: { tokens: TokenProps[]; nameOpacity?: number; interactionEnabled?: boolean }) => {
  mocks.tokens = tokens; mocks.opacity = nameOpacity; mocks.interaction = interactionEnabled; return null;
} }));
vi.mock('../../hooks/useMap', () => ({ useMap: () => ({ eraseDrawingRegions: mocks.erase, updateDrawingData: mocks.update, updateFogData: mocks.fog }) }));
vi.mock('../shared/Toast', () => ({ useToast: () => ({ showToast: mocks.toast }) }));

const drawing = (id: string, x: number): DrawingRegion => ({ id, shape: 'free', type: 'draw', color: '#000000', strokeWidth: 2, points: [{ x, y: 20 }, { x: x + 10, y: 20 }], visibility: 'public', createdBy: 'GM' } as unknown as DrawingRegion);

describe('map eraser persistence', () => {
  beforeEach(() => {
    mocks.erase.mockClear(); mocks.update.mockClear(); mocks.toast.mockClear(); mocks.fog.mockClear();
    mocks.pointer = { x: 20, y: 20 };
    mocks.characters = []; mocks.npcs = []; mocks.tokens = [];
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    useSessionStore.setState({ session: { id: 'session' } as Session, currentUser: { username: 'GM', characterId: null, isGm: true } });
    useMapStore.getState().clearMapState();
    const map = { id: 'a', width: 500, height: 500, drawingData: [drawing('first', 20), drawing('second', 200)], effectData: [], fogEnabled: false, gridEnabled: false } as unknown as Map;
    useMapStore.setState({ maps: [map], activeMap: map, drawingData: map.drawingData, drawingTool: 'eraser' });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('erases locally during the stroke and sends one ID batch on mouse-up', async () => {
    render(<MapCanvas />);
    act(() => mocks.stageProps.onMouseDown({}));
    mocks.pointer = { x: 200, y: 20 };
    act(() => mocks.stageProps.onMouseMove({}));
    act(() => mocks.stageProps.onMouseMove({}));
    expect(useMapStore.getState().drawingData).toEqual([]);
    expect(mocks.erase).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    await act(async () => mocks.stageProps.onMouseUp({}));
    expect(mocks.erase).toHaveBeenCalledTimes(1);
    expect(mocks.erase).toHaveBeenCalledWith('a', ['first', 'second']);
  });

  it('flushes a pending stroke to its original map when switching maps', async () => {
    render(<MapCanvas />);
    act(() => mocks.stageProps.onMouseDown({}));
    await act(async () => useMapStore.setState({ activeMap: { ...useMapStore.getState().activeMap!, id: 'b' }, drawingData: [] }));
    expect(mocks.erase).toHaveBeenCalledTimes(1);
    expect(mocks.erase).toHaveBeenCalledWith('a', ['first']);
  });

  it('excludes hidden NPCs and disabled PCs from both rendering passes and forwards shared opacity', () => {
    mocks.characters = [{ id: 'pc', name: 'PC' } as Character];
    mocks.npcs = [
      { id: 'public', displayName: 'Public', isVisible: true } as NPCInstance,
      { id: 'secret', displayName: 'Secret', isVisible: false } as NPCInstance,
    ];
    useSessionStore.setState({ currentUser: { username: 'Player', isGm: false, characterId: null } });
    useMapStore.setState({
      activeMap: { ...useMapStore.getState().activeMap!, showPlayerTokens: false },
      tokenPositionsByMap: { a: { characters: { pc: { x: 10, y: 20 } }, npcs: {} } },
    });
    render(<MapCanvas />);
    expect(mocks.tokens.map(token => token.id)).toEqual(['public']);
    act(() => useMapStore.setState({ activeMap: { ...useMapStore.getState().activeMap!, showPlayerTokens: true } }));
    expect(mocks.tokens.map(token => token.id)).toEqual(['public', 'pc']);
    act(() => useSessionStore.getState().updateSession({ tokenOpacity: 0 }));
    expect(mocks.opacity).toBe(0);
    act(() => useSessionStore.setState({ currentUser: { username: 'GM', isGm: true, characterId: null } }));
    expect(mocks.tokens.map(token => token.id)).toEqual(['public', 'secret', 'pc']);
  });

  it('treats a fog click as one dab and stops painting when the button is released', async () => {
    const fogMap = { ...useMapStore.getState().activeMap!, fogData: [] };
    useMapStore.setState({ maps: [fogMap], activeMap: fogMap, drawingTool: null, fogToolMode: 'reveal', fogToolShape: 'brush' });
    render(<MapCanvas />);
    act(() => mocks.stageProps.onMouseDown({}));
    await act(async () => mocks.stageProps.onMouseUp({}));
    expect(mocks.fog).toHaveBeenCalledTimes(1);
    const [mapId, fogData] = mocks.fog.mock.calls[0];
    expect(mapId).toBe('a');
    expect(fogData).toHaveLength(1);
    expect(fogData[0]).toMatchObject({ type: 'reveal', points: [{ x: 20, y: 20 }, { x: 20, y: 20 }] });

    // Hovering with no button held must not extend or commit another region.
    mocks.pointer = { x: 300, y: 300 };
    act(() => mocks.stageProps.onMouseMove({}));
    mocks.pointer = { x: 400, y: 100 };
    act(() => mocks.stageProps.onMouseMove({}));
    await act(async () => mocks.stageProps.onMouseLeave({}));
    expect(mocks.fog).toHaveBeenCalledTimes(1);
  });

  it('disables token interaction while a fog or drawing tool owns the pointer', () => {
    useMapStore.setState({ drawingTool: null });
    render(<MapCanvas />);
    expect(mocks.interaction).toBe(true);
    act(() => useMapStore.setState({ fogToolMode: 'hide' }));
    expect(mocks.interaction).toBe(false);
    act(() => useMapStore.setState({ fogToolMode: null, drawingTool: 'free' }));
    expect(mocks.interaction).toBe(false);
  });
});
