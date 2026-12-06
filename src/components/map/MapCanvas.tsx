import React, { useRef, useEffect, useLayoutEffect, useState, useCallback, useMemo } from 'react';
import { Stage, Layer, Image as KonvaImage, Circle, Text, Group } from 'react-konva';
import useImage from 'use-image';
import {
  ZoomIn,
  ZoomOut,
  Maximize,
} from 'lucide-react';
import { useMapStore, getFogBrushPixelSize } from '../../stores/mapStore';
import { useSessionStore, useIsGM } from '../../stores/sessionStore';
import { useCharacters } from '../../hooks/useCharacters';
import { useNPCs } from '../../hooks/useNPCs';
import { useMap } from '../../hooks/useMap';
import { broadcastTokenLock, broadcastTokenUnlock, broadcastMapPing } from '../../lib/tokenBroadcast';
import { TokenLayer } from './TokenLayer';
import type { TokenProps } from './Token';
import { TokenPopover } from './TokenPopover';
import { GridOverlay } from './GridOverlay';
import { FogLayer } from './FogLayer';
import { DrawingLayer } from './DrawingLayer';
import { MapEffectsLayer } from './MapEffectsLayer';
import type { FogRegion, DrawingRegion, DrawingShape, TokenSize, MapEffectTile, MapPing } from '../../types';
import { isDrawingColor } from '../../types';
import { nanoid } from 'nanoid';
import { useToast } from '../shared/Toast';
import { useSharedMeasurements } from '../../hooks/useSharedMeasurements';
import { useMeasurementSettingsStore } from '../../stores/measurementSettingsStore';
import { MeasurementOverlay } from './MeasurementOverlay';
import { usePlayerAccent } from '../../hooks/usePlayerAccents';
import { useShallow } from 'zustand/react/shallow';
import { useReducedMotion } from '../../hooks/useReducedMotion';

const TOKEN_SIZE_ORDER: TokenSize[] = [
  'tiny',
  'small',
  'medium',
  'large',
  'huge',
  'gargantuan',
];

interface PingMarkerProps {
  ping: MapPing;
  onComplete: (id: string) => void;
}

const PingMarker: React.FC<PingMarkerProps> = ({ ping, onComplete }) => {
  const accent = usePlayerAccent(ping.username);
  const reducedMotion = useReducedMotion();
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const startTime = Date.now();
    const duration = 3500;

    // Reduced motion: a still marker that simply stays for the same time.
    if (reducedMotion) {
      const timeout = setTimeout(() => onComplete(ping.id), duration);
      return () => clearTimeout(timeout);
    }

    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      if (elapsed >= duration) {
        clearInterval(interval);
        onComplete(ping.id);
      } else {
        setFrame(elapsed);
      }
    }, 30);

    return () => clearInterval(interval);
  }, [ping.id, onComplete, reducedMotion]);

  const progress = reducedMotion ? 0.3 : Math.min(1, frame / 3500);

  // Outer ripple 1
  const ripple1Radius = 10 + progress * 80;
  const ripple1Opacity = Math.max(0, 1 - progress);

  // Staggered ripple 2
  const progress2 = (progress + 0.35) % 1;
  const ripple2Radius = 10 + progress2 * 80;
  const ripple2Opacity = progress > 0.15 ? Math.max(0, 1 - progress2) : 0;

  // Blinking inner red dot
  const pulse = reducedMotion ? 0.5 : Math.abs(Math.sin(frame * 0.012));
  const dotRadius = 9 + pulse * 4;
  const dotOpacity = 0.85 + pulse * 0.15;

  return (
    <Group x={ping.x} y={ping.y}>
      <Circle
        radius={ripple1Radius}
        stroke={accent}
        strokeWidth={3}
        opacity={ripple1Opacity * 0.9}
        listening={false}
      />
      <Circle
        radius={ripple2Radius}
        stroke={accent}
        strokeWidth={2}
        opacity={ripple2Opacity * 0.7}
        listening={false}
      />
      <Circle
        radius={18}
        fill={accent}
        opacity={0.35 * dotOpacity}
        listening={false}
      />
      <Circle
        radius={dotRadius}
        fill={accent}
        stroke="#ffffff"
        strokeWidth={2.5}
        shadowColor={accent}
        shadowBlur={18}
        shadowOpacity={1}
        opacity={dotOpacity}
        listening={false}
      />
      {ping.username && <Text x={-90} y={-40} width={180} align="center" text={ping.username}
        fontSize={14} fontStyle="bold" fill={accent} stroke="#0f172a" strokeWidth={0.5} listening={false} />}
    </Group>
  );
};

// Matches the smallest reach of the eraser's hit test.
const ERASER_RING_RADIUS = 24;

interface MapCanvasProps {
  isMeasureMode?: boolean;
  isPingMode?: boolean;
}

export const MapCanvas: React.FC<MapCanvasProps> = ({ isMeasureMode = false, isPingMode = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<any>(null);


  const activeMap = useMapStore((state) => state.activeMap);
  const {
    viewportScale,
    viewportX,
    viewportY,
    stageWidth,
    stageHeight,
    selectedTokenId,
    selectedTokenType,
    fogToolMode,
    fogBrushSize,
    fogToolShape,
    drawingData,
    drawingTool,
    drawingColor,
    drawingStrokeWidth,
    drawingEmoji,
    drawingEmojiScale,
    effectPaintMode,
    effectType,
    addDrawingRegion,
    removeDrawingRegion,
    setEffectData,
    setViewportScale,
    setViewportPosition,
    setStageSize,
    selectToken,
    clearSelection,
    tokenLocks,
    setTokenLock,
    clearTokenLock,
    pings,
    addPing,
    removePing,
    fitMapToView,
    zoomTo,
  } = useMapStore(
    useShallow((state) => ({
      viewportScale: state.viewportScale,
      viewportX: state.viewportX,
      viewportY: state.viewportY,
      stageWidth: state.stageWidth,
      stageHeight: state.stageHeight,
      selectedTokenId: state.selectedTokenId,
      selectedTokenType: state.selectedTokenType,
      fogToolMode: state.fogToolMode,
      fogBrushSize: state.fogBrushSize,
      fogToolShape: state.fogToolShape,
      drawingData: state.drawingData,
      drawingTool: state.drawingTool,
      drawingColor: state.drawingColor,
      drawingStrokeWidth: state.drawingStrokeWidth,
      drawingEmoji: state.drawingEmoji,
      drawingEmojiScale: state.drawingEmojiScale,
      effectPaintMode: state.effectPaintMode,
      effectType: state.effectType,
      addDrawingRegion: state.addDrawingRegion,
      removeDrawingRegion: state.removeDrawingRegion,
      setEffectData: state.setEffectData,
      setViewportScale: state.setViewportScale,
      setViewportPosition: state.setViewportPosition,
      setStageSize: state.setStageSize,
      selectToken: state.selectToken,
      clearSelection: state.clearSelection,
      tokenLocks: state.tokenLocks,
      setTokenLock: state.setTokenLock,
      clearTokenLock: state.clearTokenLock,
      pings: state.pings,
      addPing: state.addPing,
      removePing: state.removePing,
      fitMapToView: state.fitMapToView,
      zoomTo: state.zoomTo,
    }))
  );

  const session = useSessionStore((state) => state.session);
  const currentUser = useSessionStore((state) => state.currentUser);
  const isGM = useIsGM();
  const { showOthers, privateMeasurement, setShowOthers, setPrivateMeasurement } = useMeasurementSettingsStore(
    useShallow((state) => ({
      showOthers: state.showOthers,
      privateMeasurement: state.privateMeasurement,
      setShowOthers: state.setShowOthers,
      setPrivateMeasurement: state.setPrivateMeasurement,
    }))
  );
  const sharedMeasurements = useSharedMeasurements({ sessionId: session?.id, mapId: activeMap?.id,
    owner: currentUser?.username, privateMeasurement: isGM && privateMeasurement });
  const { begin: beginMeasurement, move: moveMeasurement, release: releaseMeasurement,
    dismiss: dismissMeasurement, isDragging: isMeasuring } = sharedMeasurements;
  const tokenPositionsByMap = useMapStore((state) => state.tokenPositionsByMap);
  const measureShape = useMapStore((state) => state.measureShape);
  const { characters, moveCharacterPosition, updateCharacterDetails } = useCharacters();
  const { currentMapNPCs, moveNPCPosition, updateNPCInstanceDetails } = useNPCs();
  const { updateFogData, updateDrawingData, updateEffectData, eraseDrawingRegions } = useMap();
  const { showToast } = useToast();
  const erasedByMap = useRef(new Map<string, Set<string>>());
  const flushErasing = useCallback(() => {
    for (const [mapId, ids] of erasedByMap.current) {
      void eraseDrawingRegions(mapId, [...ids]).then((result) => {
        if (!result.success) showToast(result.error || 'Unable to save erasing; reload to restore server state', 'error');
      });
    }
    erasedByMap.current.clear();
  }, [eraseDrawingRegions, showToast]);
  const flushErasingRef = useRef(flushErasing);
  flushErasingRef.current = flushErasing;
  useEffect(() => () => flushErasingRef.current(), [activeMap?.id, drawingTool]);
  const canDrawOnMap = isGM || Boolean(session?.allowPlayersDrawings);

  const placedCharacters = useMemo(() => {
    if (!activeMap) return [];
    const mapPositions = tokenPositionsByMap[activeMap.id]?.characters;
    if (!mapPositions) return [];
    return characters
      .filter((char) => Boolean(mapPositions[char.id]))
      .map((char) => ({
        ...char,
        positionX: mapPositions[char.id].x,
        positionY: mapPositions[char.id].y,
      }));
  }, [activeMap, characters, tokenPositionsByMap]);

  useEffect(() => {
    clearSelection();
  }, [activeMap?.id, clearSelection]);

  const [mapImage] = useImage(activeMap?.imageUrl || '');
  const [currentFogStroke, setCurrentFogStroke] = useState<{ x: number; y: number }[]>([]);
  const [isPainting, setIsPainting] = useState(false);
  const [rectStart, setRectStart] = useState<{ x: number; y: number } | null>(null);
  const [rectEnd, setRectEnd] = useState<{ x: number; y: number } | null>(null);
  const [currentDrawing, setCurrentDrawing] = useState<DrawingRegion | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isErasing, setIsErasing] = useState(false);
  const [selectedTokenKeys, setSelectedTokenKeys] = useState<string[]>([]);
  const [groupDragStartPositions, setGroupDragStartPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [effectPulse, setEffectPulse] = useState(0);

  const syncStageSize = useCallback(() => {
    if (!containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    setStageSize(width, height);
  }, [setStageSize]);

  // Handle container resize
  useLayoutEffect(() => {
    syncStageSize();

    // Use ResizeObserver for more accurate resize detection
    const resizeObserver = new ResizeObserver(() => {
      syncStageSize();
    });

    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    window.addEventListener('resize', syncStageSize);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncStageSize);
    };
  }, [syncStageSize]);

  // Fit map to view once per map, when its image has loaded and the stage has
  // a size. Later resizes (window, devtools, rotation) keep the user's zoom/pan.
  const fittedMapIdRef = useRef<string | null>(null);
  const activeMapId = activeMap?.id ?? null;
  useEffect(() => {
    if (!activeMapId || !mapImage || stageWidth <= 0 || stageHeight <= 0) return;
    if (fittedMapIdRef.current === activeMapId) return;

    // Small delay to ensure stage size is properly set
    const timer = setTimeout(() => {
      fittedMapIdRef.current = activeMapId;
      fitMapToView();
    }, 100);
    return () => clearTimeout(timer);
  }, [activeMapId, mapImage, stageWidth, stageHeight, fitMapToView]);

  useEffect(() => {
    setCurrentDrawing(null);
    setIsDrawing(false);
  }, [activeMap?.id]);

  useEffect(() => {
    setIsPainting(false);
    setCurrentFogStroke([]);
    setRectStart(null);
    setRectEnd(null);
  }, [activeMap?.id, fogToolMode, fogToolShape]);

  useEffect(() => {
    if (!drawingTool || !canDrawOnMap) {
      setCurrentDrawing(null);
      setIsDrawing(false);
    }
  }, [drawingTool, canDrawOnMap]);

  useEffect(() => {
    if (!isMeasureMode) {
      dismissMeasurement();
    }
  }, [isMeasureMode, dismissMeasurement]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      const isMapCanvas = target instanceof HTMLCanvasElement && containerRef.current?.contains(target);
      if (!isMapCanvas) dismissMeasurement();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [dismissMeasurement]);

  // The pulse re-renders this whole component 25 times a second, so only run it
  // while the active map actually has animated effect tiles on it.
  const hasAnimatedEffects = Boolean(
    activeMap?.effectsEnabled && activeMap.gridEnabled && activeMap.effectData.length > 0
  );
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (!hasAnimatedEffects || reducedMotion) return;
    const timer = window.setInterval(() => setEffectPulse((prev) => (prev + 1) % 100000), 40);
    return () => window.clearInterval(timer);
  }, [hasAnimatedEffects, reducedMotion]);

  // Handle wheel zoom
  const handleWheel = useCallback(
    (e: any) => {
      e.evt.preventDefault();

      const stage = stageRef.current;
      if (!stage) return;

      const oldScale = viewportScale;
      const pointer = stage.getPointerPosition();
      if (!pointer) return;

      // Scale by how far the wheel moved rather than a fixed step per event:
      // trackpads fire dozens of small events a second, mice a few large ones.
      // deltaMode 1 reports lines (Firefox); pinch gestures arrive with ctrlKey.
      const rawDelta = e.evt.deltaMode === 1 ? e.evt.deltaY * 33 : e.evt.deltaY;
      if (!rawDelta) return; // purely horizontal scroll
      const delta = Math.max(-100, Math.min(100, rawDelta));
      const sensitivity = e.evt.ctrlKey ? 0.01 : 0.001;
      const newScale = Math.max(0.1, Math.min(5, oldScale * Math.exp(-delta * sensitivity)));

      // Calculate new position to zoom towards pointer
      const mousePointTo = {
        x: (pointer.x - viewportX) / oldScale,
        y: (pointer.y - viewportY) / oldScale,
      };

      const newPos = {
        x: pointer.x - mousePointTo.x * newScale,
        y: pointer.y - mousePointTo.y * newScale,
      };

      setViewportScale(newScale);
      setViewportPosition(newPos.x, newPos.y);
    },
    [viewportScale, viewportX, viewportY, setViewportScale, setViewportPosition]
  );

  // Handle stage drag
  const handleDragEnd = useCallback(
    (e: any) => {
      if (e.target === stageRef.current) {
        setViewportPosition(e.target.x(), e.target.y());
      }
    },
    [setViewportPosition]
  );

  // Handle background click to deselect
  const handleStageClick = useCallback(
    (e: any) => {
      if (e.target === stageRef.current || e.target.attrs?.name === 'background') {
        clearSelection();
        setSelectedTokenKeys([]);
      }
    },
    [clearSelection]
  );

  const buildTokenKey = useCallback(
    (type: 'character' | 'npc', id: string) => `${type}:${id}`,
    []
  );

  useEffect(() => {
    if (!selectedTokenId || !selectedTokenType) {
      // Selection cleared elsewhere (popover close, map change, token removed):
      // drop the multi-select rings with it.
      setSelectedTokenKeys((prev) => (prev.length ? [] : prev));
      return;
    }
    const key = buildTokenKey(selectedTokenType, selectedTokenId);
    setSelectedTokenKeys((prev) => (prev.includes(key) ? prev : [key]));
  }, [selectedTokenId, selectedTokenType, buildTokenKey]);

  /**
   * Apply a click to the selection. Returns false when a modifier-click removed
   * the token from the selection, so callers do not treat it as "selected".
   */
  const applyTokenClick = useCallback(
    (type: 'character' | 'npc', id: string, isAdditive: boolean): boolean => {
      const tokenKey = buildTokenKey(type, id);

      if (!isAdditive) {
        setSelectedTokenKeys([tokenKey]);
        selectToken(id, type);
        return true;
      }

      if (!selectedTokenKeys.includes(tokenKey)) {
        setSelectedTokenKeys([...selectedTokenKeys, tokenKey]);
        selectToken(id, type);
        return true;
      }

      // Modifier-click on a selected token removes it. If it was the primary
      // token (the one the popover shows), hand that role to another one.
      const remaining = selectedTokenKeys.filter((key) => key !== tokenKey);
      setSelectedTokenKeys(remaining);
      if (selectedTokenId === id && selectedTokenType === type) {
        const nextKey = remaining[remaining.length - 1];
        if (nextKey) {
          const separator = nextKey.indexOf(':');
          selectToken(nextKey.slice(separator + 1), nextKey.slice(0, separator) as 'character' | 'npc');
        } else {
          clearSelection();
        }
      }
      return false;
    },
    [buildTokenKey, selectedTokenKeys, selectedTokenId, selectedTokenType, selectToken, clearSelection]
  );


  const handleTokenDragStart = useCallback(
    async (id: string, type: 'character' | 'npc') => {
      if (!session || !currentUser) return;
      const tokenKey = buildTokenKey(type, id);
      setTokenLock(tokenKey, currentUser.username);
      const draggedKey = buildTokenKey(type, id);
      if (selectedTokenKeys.includes(draggedKey) && selectedTokenKeys.length > 1) {
        const positions: Record<string, { x: number; y: number }> = {};
        selectedTokenKeys.forEach((key) => {
          const [tokenType, tokenId] = key.split(':') as ['character' | 'npc', string];
          if (tokenType === 'character') {
            const token = characters.find((char) => char.id === tokenId);
            if (token) positions[key] = { x: token.positionX, y: token.positionY };
          } else {
            const token = currentMapNPCs.find((npc) => npc.id === tokenId);
            if (token) positions[key] = { x: token.positionX, y: token.positionY };
          }
        });
        setGroupDragStartPositions(positions);
      } else {
        setGroupDragStartPositions({});
      }
      await broadcastTokenLock({
        sessionId: session.id,
        tokenId: id,
        tokenType: type,
        username: currentUser.username,
      });
    },
    [session, currentUser, buildTokenKey, setTokenLock, selectedTokenKeys, characters, currentMapNPCs]
  );

  // Handle token movement
  const handleTokenDragEnd = useCallback(
    async (id: string, type: 'character' | 'npc', x: number, y: number) => {
      if (!session || !currentUser) return;
      const tokenKey = buildTokenKey(type, id);

      const draggedKey = buildTokenKey(type, id);
      const multiDrag = selectedTokenKeys.includes(draggedKey) && selectedTokenKeys.length > 1;

      try {
        let results: { success: boolean; error?: string }[] = [];
        if (multiDrag) {
          const start = groupDragStartPositions[draggedKey];
          if (start) {
            const deltaX = x - start.x;
            const deltaY = y - start.y;
            results = await Promise.all(
              selectedTokenKeys.map((key) => {
                const [tokenType, tokenId] = key.split(':') as ['character' | 'npc', string];
                const origin = groupDragStartPositions[key];
                if (!origin) return Promise.resolve({ success: true });
                const nextX = origin.x + deltaX;
                const nextY = origin.y + deltaY;
                return tokenType === 'character'
                  ? moveCharacterPosition(tokenId, nextX, nextY)
                  : moveNPCPosition(tokenId, nextX, nextY);
              })
            );
          }
        } else if (type === 'character') {
          results = [await moveCharacterPosition(id, x, y)];
        } else {
          results = [await moveNPCPosition(id, x, y)];
        }
        const failures = results.filter((result) => !result.success);
        if (failures.length) showToast(`${failures.length} token move(s) failed: ${failures[0].error || 'Unable to save position'}`, 'error');
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Unable to save token position', 'error');
      } finally {
        setGroupDragStartPositions({});
        clearTokenLock(tokenKey);
        void broadcastTokenUnlock({
          sessionId: session.id,
          tokenId: id,
          tokenType: type,
          username: currentUser.username,
        }).catch(() => undefined);
      }
    },
    [
      session,
      currentUser,
      buildTokenKey,
      moveCharacterPosition,
      moveNPCPosition,
      selectedTokenKeys,
      groupDragStartPositions,
      clearTokenLock,
      showToast,
    ]
  );

  // Can user move this token?
  const canMoveToken = useCallback(
    (type: 'character' | 'npc', id: string) => {
      if (isGM) return true;
      if (!currentUser) return false;
      const tokenKey = buildTokenKey(type, id);
      const lockOwner = tokenLocks[tokenKey];
      if (lockOwner && lockOwner !== currentUser.username) return false;
      return true;
    },
    [isGM, currentUser, tokenLocks, buildTokenKey]
  );

  const handleNPCSelect = useCallback(
    async (npcId: string, event?: any) => {
      const npc = currentMapNPCs.find((entry) => entry.id === npcId);
      if (!npc) return;

      const isAdditive = Boolean(event?.evt?.shiftKey || event?.evt?.ctrlKey || event?.evt?.metaKey);
      const isAlreadySelected = selectedTokenId === npcId && selectedTokenType === 'npc';
      applyTokenClick('npc', npcId, isAdditive);

      // A plain second click on the selected NPC offers a rename. Modifier
      // clicks only edit the selection and must never open the prompt.
      const canRename = isGM || session?.allowPlayersRenameNpcs;
      if (isAdditive || !isAlreadySelected || !canRename) return;

      const nextName = prompt('Rename NPC', npc.displayName || 'NPC');
      if (nextName === null) return;
      const trimmed = nextName.trim();
      if (!trimmed || trimmed === npc.displayName) return;

      await updateNPCInstanceDetails(npcId, { displayName: trimmed });
    },
    [
      currentMapNPCs,
      applyTokenClick,
      selectedTokenId,
      selectedTokenType,
      isGM,
      session?.allowPlayersRenameNpcs,
      updateNPCInstanceDetails,
    ]
  );

  const handleCharacterResize = useCallback(
    async (characterId: string, direction: 'increase' | 'decrease') => {
      const character = characters.find((entry) => entry.id === characterId);
      if (!character) return;

      const currentSize = character.size || 'medium';
      const currentIndex = TOKEN_SIZE_ORDER.indexOf(currentSize);
      if (currentIndex < 0) return;
      const nextIndex =
        direction === 'increase'
          ? Math.min(TOKEN_SIZE_ORDER.length - 1, currentIndex + 1)
          : Math.max(0, currentIndex - 1);
      if (nextIndex === currentIndex) return;

      await updateCharacterDetails(characterId, { size: TOKEN_SIZE_ORDER[nextIndex] });
    },
    [characters, updateCharacterDetails]
  );

  const handleCharacterSelect = useCallback(
    (characterId: string, event?: any) => {
      const isAdditive = Boolean(event?.evt?.shiftKey || event?.evt?.ctrlKey || event?.evt?.metaKey);
      applyTokenClick('character', characterId, isAdditive);
    },
    [applyTokenClick]
  );

  const handleNPCResize = useCallback(
    async (npcId: string, direction: 'increase' | 'decrease') => {
      const npc = currentMapNPCs.find((entry) => entry.id === npcId);
      if (!npc) return;
      const canResize = isGM || session?.allowPlayersMoveNpcs;
      if (!canResize) return;

      const currentSize = npc.size || 'medium';
      const currentIndex = TOKEN_SIZE_ORDER.indexOf(currentSize);
      if (currentIndex < 0) return;
      const nextIndex =
        direction === 'increase'
          ? Math.min(TOKEN_SIZE_ORDER.length - 1, currentIndex + 1)
          : Math.max(0, currentIndex - 1);

      if (nextIndex === currentIndex) return;
      await updateNPCInstanceDetails(npcId, { size: TOKEN_SIZE_ORDER[nextIndex] });
    },
    [currentMapNPCs, isGM, session?.allowPlayersMoveNpcs, updateNPCInstanceDetails]
  );

  // Convert screen coordinates to map coordinates
  const screenToMap = useCallback(
    (screenX: number, screenY: number) => {
      return {
        x: (screenX - viewportX) / viewportScale,
        y: (screenY - viewportY) / viewportScale,
      };
    },
    [viewportX, viewportY, viewportScale]
  );

  // A ring the size of the fog brush or eraser, so you can see what a stroke
  // will touch before you make it. It is moved directly on the canvas node:
  // tracking the pointer through React state would re-render the whole map.
  const brushRingRef = useRef<any>(null);
  const brushRingRadius =
    fogToolMode && isGM && fogToolShape === 'brush'
      ? getFogBrushPixelSize(fogBrushSize) / 2
      : canDrawOnMap && drawingTool === 'eraser'
      ? ERASER_RING_RADIUS
      : null;
  const moveBrushRing = useCallback(() => {
    const ring = brushRingRef.current;
    const pointer = stageRef.current?.getPointerPosition?.();
    if (!ring || !pointer || typeof ring.position !== 'function') return;
    ring.position(screenToMap(pointer.x, pointer.y));
    ring.visible(true);
  }, [screenToMap]);
  const hideBrushRing = useCallback(() => {
    const ring = brushRingRef.current;
    if (ring && typeof ring.visible === 'function') ring.visible(false);
  }, []);

  const clampToMapBounds = useCallback(
    (point: { x: number; y: number }) => {
      if (!activeMap) return point;

      return {
        x: Math.max(0, Math.min(activeMap.width, point.x)),
        y: Math.max(0, Math.min(activeMap.height, point.y)),
      };
    },
    [activeMap]
  );

  const createDrawingRegion = useCallback(
    (shape: DrawingShape, startPoint: { x: number; y: number }): DrawingRegion | null => {
      if (!isDrawingColor(drawingColor)) return null;
      return {
        id: nanoid(),
        authorRole: isGM ? 'gm' : 'player',
        authorUsername: currentUser?.username,
        shape,
        points: shape === 'free' ? [startPoint] : [startPoint, startPoint],
        strokeWidth: drawingStrokeWidth,
        color: drawingColor,
        filled: false,
        emoji: shape === 'emoji' ? drawingEmoji : undefined,
        emojiScale: shape === 'emoji' ? drawingEmojiScale : undefined,
        createdAt: new Date().toISOString(),
      };
    },
    [drawingColor, drawingStrokeWidth, drawingEmoji, drawingEmojiScale, isGM, currentUser?.username]
  );

  const getDrawingBounds = useCallback((region: DrawingRegion) => {
    const xs = region.points.map((point) => point.x);
    const ys = region.points.map((point) => point.y);
    let minX = Math.min(...xs);
    let maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);

    if (region.shape === 'emoji') {
      const halfSize = Math.max(20, region.strokeWidth * 8 * (region.emojiScale ?? 1)) / 2;
      minX -= halfSize;
      maxX += halfSize;
      minY -= halfSize;
      maxY += halfSize;
    }

    return { minX, maxX, minY, maxY };
  }, []);

  const eraseAtPoint = useCallback(
    (mapPos: { x: number; y: number }) => {
      if (!activeMap || !canDrawOnMap) return;

      const pointToSegmentDist = (
        p: { x: number; y: number },
        v: { x: number; y: number },
        w: { x: number; y: number }
      ) => {
        const l2 = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
        if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
        let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
      };

      const reversed = [...useMapStore.getState().drawingData].reverse();
      const erased = reversed.find((region) => {
        const hitRadius = Math.max(ERASER_RING_RADIUS, (region.strokeWidth || 3) * 4);
        const { minX, maxX, minY, maxY } = getDrawingBounds(region);

        if (
          mapPos.x < minX - hitRadius ||
          mapPos.x > maxX + hitRadius ||
          mapPos.y < minY - hitRadius ||
          mapPos.y > maxY + hitRadius
        ) {
          return false;
        }

        if (region.shape === 'emoji') {
          return true;
        }

        const points = region.points;
        if (!points || points.length === 0) return false;
        if (points.length === 1) {
          return Math.hypot(mapPos.x - points[0].x, mapPos.y - points[0].y) <= hitRadius;
        }

        for (let i = 0; i < points.length - 1; i++) {
          const dist = pointToSegmentDist(mapPos, points[i], points[i + 1]);
          if (dist <= hitRadius) {
            return true;
          }
        }
        return false;
      });

      if (erased) {
        const ids = erasedByMap.current.get(activeMap.id) ?? new Set<string>();
        ids.add(erased.id);
        erasedByMap.current.set(activeMap.id, ids);
        removeDrawingRegion(activeMap.id, erased.id);
      }
    },
    [activeMap, canDrawOnMap, drawingData, getDrawingBounds, removeDrawingRegion, updateDrawingData]
  );

  const handleDrawingMouseDown = useCallback(
    (_e?: unknown) => {
      if (!drawingTool || !activeMap || !canDrawOnMap) return;

      const stage = stageRef.current;
      if (!stage) return;

      const pointer = stage.getPointerPosition();
      const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));

      if (drawingTool === 'eraser') {
        setIsErasing(true);
        eraseAtPoint(mapPos);
        return;
      }

      const newRegion = createDrawingRegion(drawingTool, mapPos);
      if (!newRegion) return;

      setIsDrawing(true);
      setCurrentDrawing(newRegion);
    },
    [
      drawingTool,
      activeMap,
      canDrawOnMap,
      clampToMapBounds,
      screenToMap,
      createDrawingRegion,
      eraseAtPoint,
    ]
  );

  const handleDrawingMouseMove = useCallback(
    (_e?: unknown) => {
      if (!drawingTool || !canDrawOnMap) return;

      const stage = stageRef.current;
      if (!stage) return;

      const pointer = stage.getPointerPosition();
      const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));

      if (drawingTool === 'eraser') {
        if (isErasing) {
          eraseAtPoint(mapPos);
        }
        return;
      }

      if (!isDrawing || !currentDrawing) return;

      setCurrentDrawing((prev) => {
        if (!prev) return prev;
        if (prev.shape === 'free') {
          const lastPoint = prev.points[prev.points.length - 1];
          if (lastPoint && lastPoint.x === mapPos.x && lastPoint.y === mapPos.y) {
            return prev;
          }
          return { ...prev, points: [...prev.points, mapPos] };
        }

        const nextPoints = [...prev.points];
        nextPoints[nextPoints.length - 1] = mapPos;
        return { ...prev, points: nextPoints };
      });
    },
    [drawingTool, canDrawOnMap, isErasing, eraseAtPoint, isDrawing, currentDrawing, clampToMapBounds, screenToMap]
  );

  const handleDrawingMouseUp = useCallback(
    (_e?: unknown) => {
      if (drawingTool === 'eraser') {
        setIsErasing(false);
        flushErasing();
        return;
      }

      if (!isDrawing || !currentDrawing || !activeMap || !canDrawOnMap) return;

    const start = currentDrawing.points[0];
    const end = currentDrawing.points[currentDrawing.points.length - 1];
    const delta = start && end ? Math.hypot(end.x - start.x, end.y - start.y) : 0;
    const hasEnoughPoints =
      currentDrawing.shape === 'free'
        ? currentDrawing.points.length > 1
        : currentDrawing.shape === 'emoji'
          ? true
          : delta > 5;

    if (hasEnoughPoints) {
      const newDrawingData = [...drawingData, currentDrawing];
      addDrawingRegion(activeMap.id, currentDrawing);
      void updateDrawingData(activeMap.id, newDrawingData);
    }

    setIsDrawing(false);
    setCurrentDrawing(null);
  }, [
    isDrawing,
    currentDrawing,
    activeMap,
    drawingData,
    addDrawingRegion,
    updateDrawingData,
    flushErasing,
    drawingTool,
    canDrawOnMap,
  ]);


  const handleEffectPaint = useCallback((_e?: unknown) => {
    if (!effectPaintMode || !isGM || !activeMap?.effectsEnabled || !activeMap.gridEnabled) return;

    const stage = stageRef.current;
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));
    const gridX = Math.floor((mapPos.x - activeMap.gridOffsetX) / activeMap.gridCellSize);
    const gridY = Math.floor((mapPos.y - activeMap.gridOffsetY) / activeMap.gridCellSize);
    if (gridX < 0 || gridY < 0) return;

    const existing = activeMap.effectData.find((tile) => tile.gridX === gridX && tile.gridY === gridY);
    const nextTiles: MapEffectTile[] = existing
      ? existing.type === effectType
        ? activeMap.effectData.filter((tile) => tile.id !== existing.id)
        : activeMap.effectData.map((tile) =>
            tile.id === existing.id
              ? { ...tile, type: effectType, seed: Math.floor(Math.random() * 100000) }
              : tile
          )
      : [
          ...activeMap.effectData,
          { id: nanoid(), gridX, gridY, type: effectType, seed: Math.floor(Math.random() * 100000) },
        ];

    setEffectData(activeMap.id, nextTiles);
    void updateEffectData(activeMap.id, nextTiles);
  }, [
    effectPaintMode,
    isGM,
    activeMap,
    clampToMapBounds,
    screenToMap,
    effectType,
    setEffectData,
    updateEffectData,
  ]);

  // Fog painting handlers
  const handleFogMouseDown = useCallback(
    (_e: unknown) => {
      if (!fogToolMode || !isGM || !activeMap) return;

      const stage = stageRef.current;
      if (!stage) return;

      const pointer = stage.getPointerPosition();
      const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));

      if (fogToolShape === 'rectangle') {
        setRectStart(mapPos);
        setRectEnd(mapPos);
      } else {
        setIsPainting(true);
        setCurrentFogStroke([mapPos]);
      }
    },
    [fogToolMode, fogToolShape, isGM, activeMap, screenToMap, clampToMapBounds]
  );

  const handleFogMouseMove = useCallback(
    (_e: unknown) => {
      if (!fogToolMode || !isGM) return;

      const stage = stageRef.current;
      if (!stage) return;

      const pointer = stage.getPointerPosition();
      const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));

      if (fogToolShape === 'rectangle' && rectStart) {
        setRectEnd(mapPos);
      } else if (isPainting) {
        setCurrentFogStroke((prev) => {
          const lastPoint = prev[prev.length - 1];
          if (lastPoint && lastPoint.x === mapPos.x && lastPoint.y === mapPos.y) {
            return prev;
          }
          return [...prev, mapPos];
        });
      }
    },
    [fogToolMode, fogToolShape, isGM, isPainting, rectStart, screenToMap, clampToMapBounds]
  );

  const handleFogMouseUp = useCallback(async (_e?: unknown) => {
    if (!fogToolMode || !isGM || !activeMap) return;

    // Snapshot the gesture and reset tool state before the save round trip.
    // Otherwise a plain click (one point) never cleared `isPainting`, so later
    // hover movement kept painting and was committed when the cursor left the
    // canvas; and movement during the await kept extending a finished stroke.
    const stroke = isPainting ? currentFogStroke : [];
    const rect = fogToolShape === 'rectangle' && rectStart && rectEnd ? { start: rectStart, end: rectEnd } : null;
    setIsPainting(false);
    setCurrentFogStroke([]);
    setRectStart(null);
    setRectEnd(null);

    const isWithinMap = (point: { x: number; y: number }) =>
      point.x >= 0 && point.y >= 0 && point.x <= activeMap.width && point.y <= activeMap.height;

    let newRegion: FogRegion | null = null;

    if (rect) {
      // Create rectangle fog region constrained to map bounds
      const minX = Math.max(0, Math.min(rect.start.x, rect.end.x));
      const minY = Math.max(0, Math.min(rect.start.y, rect.end.y));
      const maxX = Math.min(activeMap.width, Math.max(rect.start.x, rect.end.x));
      const maxY = Math.min(activeMap.height, Math.max(rect.start.y, rect.end.y));

      // Only create if rectangle has some size
      if (maxX - minX > 5 && maxY - minY > 5) {
        newRegion = {
          type: fogToolMode,
          // 4 corners forming a closed path
          points: [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY },
            { x: minX, y: minY },
          ],
          brushSize: Math.max(maxX - minX, maxY - minY),
        };
      }
    } else if (stroke.length > 0) {
      const boundedStroke = stroke.filter(isWithinMap);
      // A click without a drag is a single round dab of the brush.
      const points = boundedStroke.length === 1 ? [boundedStroke[0], boundedStroke[0]] : boundedStroke;

      if (points.length > 1) {
        newRegion = {
          type: fogToolMode,
          points,
          brushSize: getFogBrushPixelSize(fogBrushSize),
        };
      }
    }

    if (!newRegion) return;

    // Append to the latest fog in the store, not the copy captured when this
    // handler was created, so two quick strokes cannot overwrite each other.
    const latestMap = useMapStore.getState().maps.find((map) => map.id === activeMap.id) ?? activeMap;
    await updateFogData(activeMap.id, [...latestMap.fogData, newRegion]);
  }, [
    fogToolMode,
    fogToolShape,
    isGM,
    activeMap,
    rectStart,
    rectEnd,
    isPainting,
    currentFogStroke,
    fogBrushSize,
    updateFogData,
  ]);

  // Zoom controls
  const handleZoomIn = () => zoomTo(viewportScale * 1.25);
  const handleZoomOut = () => zoomTo(viewportScale / 1.25);
  const handleFitToView = () => {
    // Ensure fit uses current container size (avoids stale stage dimensions)
    syncStageSize();
    requestAnimationFrame(() => fitMapToView());
  };



  const gridCellSize = activeMap?.gridCellSize ?? 0;
  const tokenSizeOverrideEnabled = activeMap?.tokenSizeOverrideEnabled ?? false;
  const mediumTokenSizePx = activeMap?.mediumTokenSizePx ?? null;
  const zoomPercent = Math.round(viewportScale * 100);
  const selectedNpc = useMemo(() => {
    if (selectedTokenType !== 'npc' || !selectedTokenId) return null;
    return currentMapNPCs.find((npc) => npc.id === selectedTokenId) ?? null;
  }, [currentMapNPCs, selectedTokenId, selectedTokenType]);
  const canResizeNpc = Boolean(isGM || session?.allowPlayersMoveNpcs);
  const selectedNpcSizeIndex = selectedNpc
    ? TOKEN_SIZE_ORDER.indexOf(selectedNpc.size || 'medium')
    : -1;

  const tokenItems: TokenProps[] = [
    ...currentMapNPCs.filter(npc => npc.isVisible || isGM).map((npc): TokenProps => ({
      id: npc.id, type: 'npc', name: npc.displayName || 'NPC', imageUrl: npc.tokenUrl,
      x: npc.positionX, y: npc.positionY, size: npc.size || 'medium', gridCellSize,
      tokenSizeOverrideEnabled, mediumTokenSizePx,
      isSelected: selectedTokenKeys.includes(buildTokenKey('npc', npc.id)),
      isDraggable: canMoveToken('npc', npc.id), isHidden: !npc.isVisible, isGM,
      statusRingColor: npc.statusRingColor,
      showResizeControls: isGM || session?.allowPlayersMoveNpcs,
      onResize: direction => handleNPCResize(npc.id, direction),
      onSelect: event => handleNPCSelect(npc.id, event),
      onDragStart: () => { void handleTokenDragStart(npc.id, 'npc'); },
      onDragEnd: (x, y) => handleTokenDragEnd(npc.id, 'npc', x, y),
    })),
    ...(activeMap?.showPlayerTokens ? placedCharacters.map((char): TokenProps => ({
      id: char.id, type: 'character', name: char.name, imageUrl: char.tokenUrl,
      x: char.positionX, y: char.positionY, size: char.size || 'medium', gridCellSize,
      tokenSizeOverrideEnabled, mediumTokenSizePx,
      isSelected: selectedTokenKeys.includes(buildTokenKey('character', char.id)),
      isDraggable: canMoveToken('character', char.id), isHidden: false, isGM,
      statusRingColor: char.statusRingColor, showResizeControls: isGM,
      onResize: direction => handleCharacterResize(char.id, direction),
      onSelect: event => handleCharacterSelect(char.id, event),
      onDragStart: () => { void handleTokenDragStart(char.id, 'character'); },
      onDragEnd: (x, y) => handleTokenDragEnd(char.id, 'character', x, y),
    })) : []),
  ];

  return (
    <div
      ref={containerRef}
      className="w-full h-full bg-slate-950 overflow-hidden relative"
      style={{ cursor: isPingMode || effectPaintMode || fogToolMode || (canDrawOnMap && drawingTool) ? 'crosshair' : 'default' }}
    >
      {isMeasureMode && <div className="absolute top-3 left-3 z-20 rounded-lg border border-slate-600 bg-slate-950/90 px-3 py-2 text-xs text-slate-200 shadow-lg">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showOthers} onChange={(event) => setShowOthers(event.target.checked)} />
          Show other players’ measurements
        </label>
        {isGM && <label className="mt-2 flex items-center gap-2">
          <input type="checkbox" checked={privateMeasurement} onChange={(event) => setPrivateMeasurement(event.target.checked)} />
          Measure privately
        </label>}
        <p className="mt-2 text-slate-400">Clears after 10 seconds or when you click elsewhere.</p>
      </div>}
      {activeMap ? (
          <Stage
            ref={stageRef}
            width={Math.max(1, stageWidth)}
            height={Math.max(1, stageHeight)}
            scaleX={viewportScale}
            scaleY={viewportScale}
            x={viewportX}
            y={viewportY}
            draggable={!isPingMode && !isMeasureMode && !effectPaintMode && !fogToolMode && !(canDrawOnMap && drawingTool)}
            onWheel={handleWheel}
            onDragEnd={handleDragEnd}
            onClick={handleStageClick}
            onTouchStart={(event) => {
              if (!isMeasureMode) return;
              event.evt.preventDefault();
              const pointer = stageRef.current?.getPointerPosition();
              if (pointer) beginMeasurement(clampToMapBounds(screenToMap(pointer.x, pointer.y)), measureShape);
            }}
            onTouchMove={(event) => {
              if (!isMeasureMode || !isMeasuring) return;
              event.evt.preventDefault();
              const pointer = stageRef.current?.getPointerPosition();
              if (pointer) moveMeasurement(clampToMapBounds(screenToMap(pointer.x, pointer.y)));
            }}
            onTouchEnd={() => { if (isMeasureMode) releaseMeasurement(); }}
            onMouseDown={(e) => {
              if (isPingMode) {
                const stage = stageRef.current;
                if (stage && activeMap) {
                  const pointer = stage.getPointerPosition();
                  const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));
                  const pingId = `ping_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                  const ping = {
                    id: pingId,
                    mapId: activeMap.id,
                    x: mapPos.x,
                    y: mapPos.y,
                    createdAt: Date.now(),
                    username: currentUser?.username,
                  };
                  addPing(ping);
                  if (session?.id) {
                    void broadcastMapPing({
                      sessionId: session.id,
                      mapId: activeMap.id,
                      x: mapPos.x,
                      y: mapPos.y,
                      id: pingId,
                      username: currentUser?.username,
                    });
                  }
                }
                return;
              }
              if (isMeasureMode) {
                const stage = stageRef.current;
                if (stage) {
                  const pointer = stage.getPointerPosition();
                  const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));
                  beginMeasurement(mapPos, measureShape);
                }
                return;
              }
              dismissMeasurement();
              if (effectPaintMode) handleEffectPaint(e);
              else if (fogToolMode) handleFogMouseDown(e);
              else if (canDrawOnMap && drawingTool) handleDrawingMouseDown(e);
            }}
            onMouseMove={(e) => {
              if (brushRingRadius !== null) moveBrushRing();
              if (isMeasureMode && isMeasuring) {
                const stage = stageRef.current;
                if (stage) {
                  const pointer = stage.getPointerPosition();
                  const mapPos = clampToMapBounds(screenToMap(pointer.x, pointer.y));
                  moveMeasurement(mapPos);
                }
                return;
              }
              if (fogToolMode) handleFogMouseMove(e);
              else if (canDrawOnMap && drawingTool) handleDrawingMouseMove(e);
            }}
            onMouseUp={(e) => {
              if (isMeasureMode && isMeasuring) {
                releaseMeasurement();
                return;
              }
              if (fogToolMode) handleFogMouseUp(e);
              else if (canDrawOnMap && drawingTool) handleDrawingMouseUp(e);
            }}
            onMouseLeave={(e) => {
              hideBrushRing();
              if (fogToolMode) handleFogMouseUp(e);
              else if (canDrawOnMap && drawingTool) handleDrawingMouseUp(e);
            }}
          >
            {/* Map image layer */}
            <Layer key={`map-surface-${activeMap.id}`}>
              <KonvaImage
                image={mapImage}
                width={activeMap.width}
                height={activeMap.height}
                name="background"
              />
            </Layer>

            {/* Grid overlay */}
            {activeMap.gridEnabled && (
              <Layer>
                <GridOverlay
                  width={activeMap.width}
                  height={activeMap.height}
                  cellSize={gridCellSize}
                  offsetX={activeMap.gridOffsetX}
                  offsetY={activeMap.gridOffsetY}
                  color={activeMap.gridColor}
                />
              </Layer>
            )}

            {/* Drawing layer */}
            <Layer listening={false} hitGraphEnabled={false}>
              <DrawingLayer
                drawings={drawingData}
                isGM={isGM}
                currentDrawing={isDrawing ? currentDrawing : null}
              />
            </Layer>

            {activeMap.effectsEnabled && activeMap.gridEnabled && (
              <Layer listening={false} hitGraphEnabled={false}>
                <MapEffectsLayer map={activeMap} pulse={effectPulse} />
              </Layer>
            )}

            <TokenLayer key={activeMap.id} tokens={tokenItems} nameOpacity={session?.tokenOpacity}
              interactionEnabled={
                !isMeasureMode && !isPingMode && !effectPaintMode && !fogToolMode && !(canDrawOnMap && drawingTool)
              } />

            {/* Fog of war layer */}
            {activeMap.fogEnabled && (
              <Layer listening={false} hitGraphEnabled={false}>
                <FogLayer
                  width={activeMap.width}
                  height={activeMap.height}
                  fogData={activeMap.fogData}
                  defaultState={activeMap.fogDefaultState}
                  isGM={isGM}
                  currentStroke={isPainting ? currentFogStroke : []}
                  currentBrushSize={getFogBrushPixelSize(fogBrushSize)}
                  currentMode={fogToolMode}
                  rectStart={rectStart}
                  rectEnd={rectEnd}
                  fogToolShape={fogToolShape}
                />
              </Layer>
            )}

            <MeasurementOverlay measurements={sharedMeasurements.measurements} scale={viewportScale}
              cellSize={activeMap.gridCellSize || 50} owner={currentUser?.username}
              showOthers={showOthers} now={sharedMeasurements.now} />

            {/* Pings Overlay Layer */}
            <Layer key="pings-layer">
              {pings
                .filter((p) => p.mapId === activeMap.id)
                .map((ping) => (
                  <PingMarker key={ping.id} ping={ping} onComplete={removePing} />
                ))}
              {brushRingRadius !== null && (
                <Circle
                  ref={brushRingRef}
                  visible={false}
                  radius={brushRingRadius}
                  stroke="#ffffff"
                  strokeWidth={1.5 / viewportScale}
                  dash={[6 / viewportScale, 4 / viewportScale]}
                  shadowColor="#000000"
                  shadowBlur={3}
                  shadowOpacity={0.9}
                  listening={false}
                />
              )}
            </Layer>
          </Stage>
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-center">
              <img src="/favicon.svg" alt="" className="mx-auto mb-4 h-14 w-14 opacity-60" />
              <p className="text-slate-400 text-lg mb-2">No map loaded</p>
              {isGM ? (
                <p className="text-slate-500 text-sm">
                  Upload a map from the GM panel to get started
                </p>
              ) : (
                <p className="text-slate-500 text-sm">
                  Waiting for GM to load a map...
                </p>
              )}
            </div>
          </div>
        )}

      {/* Fog tool indicator */}
      {fogToolMode && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-slate-900/90 backdrop-blur-sm rounded-lg px-4 py-2 border border-slate-600">
          <span className="text-slate-100">
            Fog Tool: <span className="font-semibold capitalize">{fogToolMode}</span>
            {' - '}
            <span className="capitalize">{fogToolShape}</span>
          </span>
        </div>
      )}

      {effectPaintMode && (
        <div className="absolute bottom-4 left-4 bg-slate-900/90 text-white px-3 py-1 rounded-lg text-sm">
          Effect Paint: <span className="font-semibold capitalize">{effectType}</span>
        </div>
      )}

      {/* Drawing tool indicator */}
      {drawingTool && canDrawOnMap && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-slate-950/50 px-4 py-1.5 backdrop-blur-2xl shadow-2xl text-slate-100 text-xs font-semibold">
          <span>
            Drawing Tool: <span className="font-semibold capitalize text-blue-400">{drawingTool}</span>
          </span>
        </div>
      )}

      {/* Map controls overlay - Bottom left */}
      {activeMap && (
        <div data-map-controls className="absolute bottom-4 left-4 flex flex-col gap-2 z-30">
          {/* Zoom controls */}
          <div className="bg-slate-950/50 backdrop-blur-2xl rounded-2xl border border-white/15 p-2.5 shadow-2xl">
            <div className="flex items-center gap-2 mb-2">
              <button
                onClick={handleZoomOut}
                className="p-1.5 hover:bg-slate-700/60 rounded-xl transition-colors text-slate-300 hover:text-slate-100"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              {/* Zoom slider */}
              <input
                type="range"
                min="10"
                max="500"
                value={zoomPercent}
                onChange={(e) => zoomTo(parseInt(e.target.value) / 100)}
                className="w-24 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
              />

              <button
                onClick={handleZoomIn}
                className="p-1.5 hover:bg-slate-700/60 rounded-xl transition-colors text-slate-300 hover:text-slate-100"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400 font-mono">{zoomPercent}%</span>
              <button
                onClick={handleFitToView}
                className="p-1.5 hover:bg-slate-700/60 rounded-xl transition-colors text-slate-300 hover:text-slate-100"
                title="Fit to View"
              >
                <Maximize className="w-4 h-4" />
              </button>
            </div>
          </div>
          {selectedNpc && canResizeNpc && selectedNpcSizeIndex >= 0 && (
            <div className="bg-slate-950/50 backdrop-blur-2xl rounded-2xl border border-white/15 p-2.5 shadow-2xl">
              <div className="text-xs text-slate-400 mb-2">
                NPC Size:{' '}
                <span className="text-slate-200">{selectedNpc.displayName || 'NPC'}</span>
              </div>
              <input
                type="range"
                min="0"
                max={TOKEN_SIZE_ORDER.length - 1}
                value={selectedNpcSizeIndex}
                onChange={(e) => {
                  const nextIndex = parseInt(e.target.value, 10);
                  const nextSize = TOKEN_SIZE_ORDER[nextIndex];
                  if (nextSize) {
                    void updateNPCInstanceDetails(selectedNpc.id, { size: nextSize });
                  }
                }}
                className="w-40 h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-tempest-400"
              />
              <div className="mt-1 text-xs text-slate-500 capitalize">
                {TOKEN_SIZE_ORDER[selectedNpcSizeIndex]}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Floating Token Popover */}
      <TokenPopover />
    </div>
  );
};
