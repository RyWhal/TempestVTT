import React, { useRef, useEffect, useLayoutEffect, useState, useCallback, useMemo } from 'react';
import { Stage, Layer, Image as KonvaImage, Circle } from 'react-konva';
import useImage from 'use-image';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import { useMapStore, getFogBrushPixelSize } from '../../stores/mapStore';
import { useSessionStore, useIsGM } from '../../stores/sessionStore';
import { useUndoStore } from '../../stores/undoStore';
import { useCharacters } from '../../hooks/useCharacters';
import { useNPCs } from '../../hooks/useNPCs';
import { useMap } from '../../hooks/useMap';
import { broadcastMapPing } from '../../lib/tokenBroadcast';
import { fogStrokeTolerance, PEN_STROKE_TOLERANCE, simplifyStroke } from '../../lib/strokes';
import { hasModifier, isTypingTarget } from '../../lib/keyboard';
import { trackedHp } from '../../lib/npcHp';
import { TokenLayer } from './TokenLayer';
import type { TokenProps } from './Token';
import { TokenPopover } from './TokenPopover';
import { GridOverlay } from './GridOverlay';
import { FogLayer } from './FogLayer';
import { DrawingLayer } from './DrawingLayer';
import { MapEffectsLayer } from './MapEffectsLayer';
import { PingMarker } from './PingMarker';
import { ERASER_RADIUS, findDrawingAt } from './drawingHitTest';
import { tokenKey, useTokenMoves, type TokenType } from './useTokenMoves';
import type { FogRegion, DrawingRegion, DrawingShape, TokenSize, MapEffectTile } from '../../types';
import { isDrawingColor } from '../../types';
import { nanoid } from 'nanoid';
import { useToast } from '../shared/Toast';
import { useSharedMeasurements } from '../../hooks/useSharedMeasurements';
import { useMeasurementSettingsStore } from '../../stores/measurementSettingsStore';
import { MeasurementOverlay } from './MeasurementOverlay';
import { useShallow } from 'zustand/react/shallow';

const TOKEN_SIZE_ORDER: TokenSize[] = [
  'tiny',
  'small',
  'medium',
  'large',
  'huge',
  'gargantuan',
];

interface Point { x: number; y: number }

/** What the pointer is doing between press and release with a map tool. */
type Gesture =
  | { kind: 'fog-brush'; mapId: string; mode: FogRegion['type']; brushSize: number; points: Point[] }
  | { kind: 'fog-rect'; mapId: string; mode: FogRegion['type']; start: Point; end: Point }
  | { kind: 'draw'; mapId: string; region: DrawingRegion }
  | { kind: 'erase' }
  | { kind: 'measure' }
  | { kind: 'effect'; mapId: string; removing: boolean; before: MapEffectTile[]; last: string };

const NO_POINTS: Point[] = [];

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
    removeDrawingRegion,
    setEffectData,
    setViewportPosition,
    zoomAround,
    setStageSize,
    selectToken,
    clearSelection,
    tokenLocks,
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
      removeDrawingRegion: state.removeDrawingRegion,
      setEffectData: state.setEffectData,
      setViewportPosition: state.setViewportPosition,
      zoomAround: state.zoomAround,
      setStageSize: state.setStageSize,
      selectToken: state.selectToken,
      clearSelection: state.clearSelection,
      tokenLocks: state.tokenLocks,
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
    dismiss: dismissMeasurement } = sharedMeasurements;
  const tokenPositionsByMap = useMapStore((state) => state.tokenPositionsByMap);
  const measureShape = useMapStore((state) => state.measureShape);
  const { characters } = useCharacters();
  const { currentMapNPCs, updateNPCInstanceDetails } = useNPCs();
  const { updateFogData, addDrawing, updateEffectData, eraseDrawingRegions } = useMap();
  const { showToast } = useToast();
  const pushUndo = useUndoStore((state) => state.push);
  const activeMapId = activeMap?.id ?? null;

  // ---- Which tool has the pointer ----
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const [isPinching, setIsPinching] = useState(false);
  const canDrawOnMap = isGM || Boolean(session?.allowPlayersDrawings);
  const isDrawActive = Boolean(canDrawOnMap && drawingTool);
  const isFogActive = Boolean(isGM && fogToolMode);
  const isEffectActive = Boolean(isGM && effectPaintMode && activeMap?.effectsEnabled && activeMap.gridEnabled);
  const hasTool = isPingMode || isMeasureMode || isEffectActive || isFogActive || isDrawActive;
  /** Holding Space lends the pointer back to the map, to pan without leaving the tool. */
  const toolHasPointer = hasTool && !isSpaceHeld;

  // ---- Erasing: gone from the screen at once, saved as one batch per stroke ----
  const erasedByMap = useRef(new Map<string, Map<string, DrawingRegion>>());
  const flushErasing = useCallback(() => {
    for (const [mapId, erased] of erasedByMap.current) {
      const drawings = [...erased.values()];
      void eraseDrawingRegions(mapId, [...erased.keys()]).then((result) => {
        if (!result.success) {
          showToast(result.error || 'Unable to save erasing; reload to restore server state', 'error');
          return;
        }
        pushUndo({
          label: drawings.length === 1 ? 'erased drawing' : `${drawings.length} erased drawings`,
          run: async () => {
            const results = await Promise.all(drawings.map((drawing) => addDrawing(mapId, drawing)));
            return results.find((item) => !item.success) ?? { success: true };
          },
        });
      });
    }
    erasedByMap.current.clear();
  }, [eraseDrawingRegions, addDrawing, pushUndo, showToast]);
  const flushErasingRef = useRef(flushErasing);
  flushErasingRef.current = flushErasing;
  useEffect(() => () => flushErasingRef.current(), [activeMapId, drawingTool]);

  const placedCharacters = useMemo(() => {
    const mapPositions = activeMapId ? tokenPositionsByMap[activeMapId]?.characters : undefined;
    if (!mapPositions) return [];
    return characters
      .filter((char) => Boolean(mapPositions[char.id]))
      .map((char) => ({
        ...char,
        positionX: mapPositions[char.id].x,
        positionY: mapPositions[char.id].y,
      }));
  }, [activeMapId, characters, tokenPositionsByMap]);

  useEffect(() => {
    clearSelection();
  }, [activeMapId, clearSelection]);

  const [mapImage, mapImageStatus] = useImage(activeMap?.imageUrl || '');
  const [fogPreview, setFogPreview] = useState<{ points: Point[]; start: Point | null; end: Point | null } | null>(null);
  const [drawingPreview, setDrawingPreview] = useState<DrawingRegion | null>(null);
  const [selectedTokenKeys, setSelectedTokenKeys] = useState<string[]>([]);
  const [isTokenHeld, setIsTokenHeld] = useState(false);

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

  // ---- Zoom and pan ----
  const handleWheel = useCallback(
    (e: any) => {
      e.evt.preventDefault();
      const pointer = stageRef.current?.getPointerPosition();
      if (!pointer) return;

      // Scale by how far the wheel moved rather than a fixed step per event:
      // trackpads fire dozens of small events a second, mice a few large ones.
      // deltaMode 1 reports lines (Firefox); pinch gestures arrive with ctrlKey.
      const rawDelta = e.evt.deltaMode === 1 ? e.evt.deltaY * 33 : e.evt.deltaY;
      if (!rawDelta) return; // purely horizontal scroll
      const delta = Math.max(-100, Math.min(100, rawDelta));
      const sensitivity = e.evt.ctrlKey ? 0.01 : 0.001;
      zoomAround(Math.exp(-delta * sensitivity), pointer);
    },
    [zoomAround]
  );

  const handleDragEnd = useCallback(
    (e: any) => {
      if (e.target === stageRef.current) {
        setViewportPosition(e.target.x(), e.target.y());
      }
    },
    [setViewportPosition]
  );

  // ---- Selecting tokens ----
  const wasPinched = useRef(false);
  // The map image and drawings take no clicks, so the stage itself is the background.
  const handleBackgroundClick = useCallback(
    (e: any) => {
      if (e.target !== stageRef.current || wasPinched.current) return;
      clearSelection();
      setSelectedTokenKeys([]);
    },
    [clearSelection]
  );

  useEffect(() => {
    if (!selectedTokenId || !selectedTokenType) {
      // Selection cleared elsewhere (popover close, map change, token removed):
      // drop the multi-select rings with it.
      setSelectedTokenKeys((prev) => (prev.length ? [] : prev));
      return;
    }
    const key = tokenKey(selectedTokenType, selectedTokenId);
    setSelectedTokenKeys((prev) => (prev.includes(key) ? prev : [key]));
  }, [selectedTokenId, selectedTokenType]);

  const handleTokenSelect = useCallback(
    (type: TokenType, id: string, event?: any) => {
      const key = tokenKey(type, id);
      const isAdditive = Boolean(event?.evt?.shiftKey || event?.evt?.ctrlKey || event?.evt?.metaKey);

      if (!isAdditive) {
        setSelectedTokenKeys([key]);
        selectToken(id, type);
        return;
      }

      if (!selectedTokenKeys.includes(key)) {
        setSelectedTokenKeys([...selectedTokenKeys, key]);
        selectToken(id, type);
        return;
      }

      // Modifier-click on a selected token removes it. If it was the primary
      // token (the one the popover shows), hand that role to another one.
      const remaining = selectedTokenKeys.filter((other) => other !== key);
      setSelectedTokenKeys(remaining);
      if (selectedTokenId === id && selectedTokenType === type) {
        const nextKey = remaining[remaining.length - 1];
        if (nextKey) {
          const separator = nextKey.indexOf(':');
          selectToken(nextKey.slice(separator + 1), nextKey.slice(0, separator) as TokenType);
        } else {
          clearSelection();
        }
      }
    },
    [selectedTokenKeys, selectedTokenId, selectedTokenType, selectToken, clearSelection]
  );

  // ---- Moving tokens ----
  const allowPlayersMoveNpcs = session?.allowPlayersMoveNpcs ?? true;
  const username = currentUser?.username;
  const canMoveToken = useCallback(
    (type: TokenType, id: string) => {
      if (isGM) return true;
      if (!username) return false;
      if (type === 'npc' && !allowPlayersMoveNpcs) return false;
      const lockOwner = tokenLocks[tokenKey(type, id)];
      return !lockOwner || lockOwner === username;
    },
    [isGM, username, allowPlayersMoveNpcs, tokenLocks]
  );
  const { startDrag, moveDrag, endDrag, nudge, isDragging } = useTokenMoves({
    stageRef, selectedKeys: selectedTokenKeys, canMove: canMoveToken,
  });
  const handleTokenDragStart = useCallback((type: TokenType, id: string) => {
    setIsTokenHeld(true);
    startDrag(type, id);
  }, [startDrag]);
  const handleTokenDragEnd = useCallback((type: TokenType, id: string, x: number, y: number) => {
    setIsTokenHeld(false);
    return endDrag(type, id, x, y);
  }, [endDrag]);

  // ---- Map coordinates ----
  const screenToMap = useCallback(
    (screenX: number, screenY: number) => ({
      x: (screenX - viewportX) / viewportScale,
      y: (screenY - viewportY) / viewportScale,
    }),
    [viewportX, viewportY, viewportScale]
  );

  const mapWidth = activeMap?.width ?? 0;
  const mapHeight = activeMap?.height ?? 0;
  /** Where the pointer is on the map, kept inside its edges. */
  const getMapPoint = useCallback((): Point | null => {
    const pointer = stageRef.current?.getPointerPosition?.();
    if (!pointer) return null;
    const point = screenToMap(pointer.x, pointer.y);
    return {
      x: Math.max(0, Math.min(mapWidth, point.x)),
      y: Math.max(0, Math.min(mapHeight, point.y)),
    };
  }, [screenToMap, mapWidth, mapHeight]);

  // A ring the size of the fog brush or eraser, so you can see what a stroke
  // will touch before you make it. It is moved directly on the canvas node:
  // tracking the pointer through React state would re-render the whole map.
  const brushRingRef = useRef<any>(null);
  const brushRingRadius =
    isFogActive && fogToolShape === 'brush'
      ? getFogBrushPixelSize(fogBrushSize) / 2
      : isDrawActive && drawingTool === 'eraser'
      ? ERASER_RADIUS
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

  // ---- Tool gestures ----
  // The stroke in progress lives in a ref and is drawn at most once per frame.
  // Release always commits what the pointer actually did, even when React has
  // not yet rendered the last movement.
  const gesture = useRef<Gesture | null>(null);
  const previewFrame = useRef<number | null>(null);

  const showPreview = useCallback(() => {
    if (previewFrame.current !== null) return;
    previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = null;
      const current = gesture.current;
      if (current?.kind === 'fog-brush') setFogPreview({ points: [...current.points], start: null, end: null });
      else if (current?.kind === 'fog-rect') setFogPreview({ points: NO_POINTS, start: current.start, end: current.end });
      else if (current?.kind === 'draw') setDrawingPreview({ ...current.region, points: [...current.region.points] });
    });
  }, []);

  const endPreview = useCallback(() => {
    if (previewFrame.current !== null) cancelAnimationFrame(previewFrame.current);
    previewFrame.current = null;
    setFogPreview(null);
    setDrawingPreview(null);
  }, []);

  /** Drop the gesture without saving it. Anything already erased stays erased. */
  const cancelGesture = useCallback(() => {
    const current = gesture.current;
    gesture.current = null;
    endPreview();
    if (current?.kind === 'erase') flushErasingRef.current();
    if (current?.kind === 'measure') dismissMeasurement();
    if (current?.kind === 'effect') setEffectData(current.mapId, current.before);
  }, [endPreview, dismissMeasurement, setEffectData]);

  // Switching map or tool mid-stroke abandons the stroke.
  useEffect(() => cancelGesture, [
    activeMapId, fogToolMode, fogToolShape, drawingTool, canDrawOnMap, isEffectActive, cancelGesture,
  ]);

  const sendPing = useCallback((point: Point) => {
    if (!activeMapId) return;
    const ping = {
      id: `ping_${nanoid(10)}`, mapId: activeMapId, x: point.x, y: point.y, username,
    };
    addPing({ ...ping, createdAt: Date.now() });
    if (session?.id) void broadcastMapPing({ sessionId: session.id, ...ping }).catch(() => undefined);
  }, [activeMapId, username, addPing, session?.id]);

  const eraseAt = useCallback((mapId: string, point: Point) => {
    const found = findDrawingAt(useMapStore.getState().drawingData, point);
    if (!found) return;
    const erased = erasedByMap.current.get(mapId) ?? new Map<string, DrawingRegion>();
    erased.set(found.id, found);
    erasedByMap.current.set(mapId, erased);
    removeDrawingRegion(mapId, found.id);
  }, [removeDrawingRegion]);

  const paintEffectAt = useCallback((current: Extract<Gesture, { kind: 'effect' }>, point: Point) => {
    const map = useMapStore.getState().activeMap;
    if (!map || map.id !== current.mapId || map.gridCellSize <= 0) return;
    const gridX = Math.floor((point.x - map.gridOffsetX) / map.gridCellSize);
    const gridY = Math.floor((point.y - map.gridOffsetY) / map.gridCellSize);
    const cell = `${gridX},${gridY}`;
    if (current.last === cell) return;
    current.last = cell;
    const others = map.effectData.filter((tile) => tile.gridX !== gridX || tile.gridY !== gridY);
    setEffectData(map.id, current.removing ? others : [
      ...others, { id: nanoid(), gridX, gridY, type: effectType, seed: Math.floor(Math.random() * 100000) },
    ]);
  }, [effectType, setEffectData]);

  const createDrawingRegion = useCallback(
    (shape: DrawingShape, startPoint: Point): DrawingRegion | null => {
      if (!isDrawingColor(drawingColor)) return null;
      return {
        id: nanoid(),
        authorRole: isGM ? 'gm' : 'player',
        authorUsername: username,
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
    [drawingColor, drawingStrokeWidth, drawingEmoji, drawingEmojiScale, isGM, username]
  );

  const saveFogRegion = useCallback(async (mapId: string, region: FogRegion) => {
    const fogNow = () => useMapStore.getState().maps.find((map) => map.id === mapId)?.fogData ?? [];
    // Append to the latest fog in the store, not the copy captured when this
    // handler was created, so two quick strokes cannot overwrite each other.
    const result = await updateFogData(mapId, [...fogNow(), region]);
    if (!result.success) {
      showToast(result.error || 'Unable to save fog', 'error');
      return;
    }
    pushUndo({
      label: 'fog stroke',
      run: async () => {
        const fog = fogNow();
        const wanted = JSON.stringify(region);
        const index = fog.map((item) => item === region || JSON.stringify(item) === wanted).lastIndexOf(true);
        if (index === -1) return { success: false, error: 'The fog has been reset since then' };
        return updateFogData(mapId, fog.filter((_, position) => position !== index));
      },
    });
  }, [updateFogData, pushUndo, showToast]);

  const saveDrawing = useCallback(async (mapId: string, drawing: DrawingRegion) => {
    const result = await addDrawing(mapId, drawing);
    if (!result.success) {
      showToast(result.error || 'Unable to save drawing', 'error');
      return;
    }
    pushUndo({ label: 'drawing', run: () => eraseDrawingRegions(mapId, [drawing.id]) });
  }, [addDrawing, eraseDrawingRegions, pushUndo, showToast]);

  const saveEffects = useCallback(async (mapId: string, before: MapEffectTile[]) => {
    const tiles = useMapStore.getState().maps.find((map) => map.id === mapId)?.effectData ?? [];
    if (tiles === before) return;
    // Tiles were shown as they were painted. Saving starts from the earlier
    // ones, so that they are what comes back if it fails.
    setEffectData(mapId, before);
    const result = await updateEffectData(mapId, tiles);
    if (!result.success) {
      showToast(result.error || 'Unable to save effects', 'error');
      return;
    }
    pushUndo({ label: 'effect', run: () => updateEffectData(mapId, before) });
  }, [setEffectData, updateEffectData, pushUndo, showToast]);

  const finishGesture = useCallback(() => {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    endPreview();

    if (current.kind === 'measure') releaseMeasurement();
    else if (current.kind === 'erase') flushErasing();
    else if (current.kind === 'effect') void saveEffects(current.mapId, current.before);
    else if (current.kind === 'draw') {
      const { region } = current;
      const first = region.points[0];
      const last = region.points[region.points.length - 1];
      const isWorthKeeping =
        region.shape === 'emoji' ||
        (region.shape === 'free' ? region.points.length > 1 : Math.hypot(last.x - first.x, last.y - first.y) > 5);
      if (!isWorthKeeping) return;
      void saveDrawing(current.mapId, region.shape === 'free'
        ? { ...region, points: simplifyStroke(region.points, PEN_STROKE_TOLERANCE) }
        : region);
    } else if (current.kind === 'fog-rect') {
      const minX = Math.min(current.start.x, current.end.x);
      const minY = Math.min(current.start.y, current.end.y);
      const maxX = Math.max(current.start.x, current.end.x);
      const maxY = Math.max(current.start.y, current.end.y);
      if (maxX - minX <= 5 || maxY - minY <= 5) return;
      void saveFogRegion(current.mapId, {
        type: current.mode,
        // 4 corners forming a closed path
        points: [
          { x: minX, y: minY },
          { x: maxX, y: minY },
          { x: maxX, y: maxY },
          { x: minX, y: maxY },
          { x: minX, y: minY },
        ],
        brushSize: Math.max(maxX - minX, maxY - minY),
      });
    } else {
      const points = simplifyStroke(current.points, fogStrokeTolerance(current.brushSize));
      void saveFogRegion(current.mapId, {
        type: current.mode,
        // A click without a drag is a single round dab of the brush.
        points: points.length === 1 ? [points[0], points[0]] : points,
        brushSize: current.brushSize,
      });
    }
  }, [endPreview, releaseMeasurement, flushErasing, saveEffects, saveDrawing, saveFogRegion]);

  const beginGesture = useCallback((e?: any) => {
    if (!activeMapId || e?.evt?.button) return; // only the main button uses tools
    const point = getMapPoint();
    if (!point) return;
    if (!toolHasPointer) {
      if (!hasTool && e?.evt?.altKey) sendPing(point);
      else if (!hasTool) dismissMeasurement();
      return;
    }
    // A release outside the window never arrives; finish that stroke first.
    if (gesture.current) finishGesture();

    if (isPingMode) {
      sendPing(point);
      return;
    }
    if (isMeasureMode) {
      gesture.current = { kind: 'measure' };
      beginMeasurement(point, measureShape);
      return;
    }
    dismissMeasurement();

    if (isEffectActive) {
      const map = useMapStore.getState().activeMap;
      if (!map) return;
      const gridX = Math.floor((point.x - map.gridOffsetX) / map.gridCellSize);
      const gridY = Math.floor((point.y - map.gridOffsetY) / map.gridCellSize);
      const existing = map.effectData.find((tile) => tile.gridX === gridX && tile.gridY === gridY);
      const next: Gesture = {
        kind: 'effect', mapId: map.id, removing: existing?.type === effectType, before: map.effectData, last: '',
      };
      gesture.current = next;
      paintEffectAt(next, point);
    } else if (isFogActive && fogToolMode) {
      gesture.current = fogToolShape === 'rectangle'
        ? { kind: 'fog-rect', mapId: activeMapId, mode: fogToolMode, start: point, end: point }
        : { kind: 'fog-brush', mapId: activeMapId, mode: fogToolMode,
            brushSize: getFogBrushPixelSize(fogBrushSize), points: [point] };
      showPreview();
    } else if (isDrawActive && drawingTool === 'eraser') {
      gesture.current = { kind: 'erase' };
      eraseAt(activeMapId, point);
    } else if (isDrawActive && drawingTool) {
      const region = createDrawingRegion(drawingTool as DrawingShape, point);
      if (!region) return;
      gesture.current = { kind: 'draw', mapId: activeMapId, region };
      showPreview();
    }
  }, [
    activeMapId, getMapPoint, toolHasPointer, hasTool, isPingMode, isMeasureMode, isEffectActive, isFogActive,
    isDrawActive, sendPing, dismissMeasurement, finishGesture, beginMeasurement, measureShape, effectType,
    paintEffectAt, fogToolMode, fogToolShape, fogBrushSize, showPreview, drawingTool, eraseAt, createDrawingRegion,
  ]);

  const continueGesture = useCallback(() => {
    if (brushRingRadius !== null) moveBrushRing();
    const current = gesture.current;
    const point = current && getMapPoint();
    if (!current || !point) return;

    if (current.kind === 'measure') moveMeasurement(point);
    else if (current.kind === 'erase') {
      if (activeMapId) eraseAt(activeMapId, point);
    } else if (current.kind === 'effect') paintEffectAt(current, point);
    else if (current.kind === 'fog-rect') {
      current.end = point;
      showPreview();
    } else {
      const points = current.kind === 'fog-brush' ? current.points : current.region.points;
      const last = points[points.length - 1];
      if (last.x === point.x && last.y === point.y) return;
      if (current.kind === 'fog-brush' || current.region.shape === 'free') points.push(point);
      else points[points.length - 1] = point;
      showPreview();
    }
  }, [brushRingRadius, moveBrushRing, getMapPoint, moveMeasurement, activeMapId, eraseAt, paintEffectAt, showPreview]);

  // ---- Touch: one finger does what the mouse does, two pinch and pan ----
  const pinch = useRef<{ distance: number; center: Point } | null>(null);
  const readPinch = (touches: TouchList) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const [a, b] = [touches[0], touches[1]];
    return {
      distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      center: {
        x: (a.clientX + b.clientX) / 2 - (rect?.left ?? 0),
        y: (a.clientY + b.clientY) / 2 - (rect?.top ?? 0),
      },
    };
  };

  const handleTouchStart = (e: any) => {
    const touches: TouchList | undefined = e?.evt?.touches;
    if (touches && touches.length >= 2) {
      if (isDragging()) return; // a second finger must not drop the token in hand
      cancelGesture();
      stageRef.current?.stopDrag?.();
      pinch.current = readPinch(touches);
      wasPinched.current = true;
      setIsPinching(true);
      return;
    }
    if (!toolHasPointer) return;
    // Without this the browser repeats the touch as a mouse press.
    e?.evt?.preventDefault?.();
    beginGesture(e);
  };

  const handleTouchMove = (e: any) => {
    const touches: TouchList | undefined = e?.evt?.touches;
    if (pinch.current) {
      if (!touches || touches.length < 2) return;
      e.evt.preventDefault?.();
      const next = readPinch(touches);
      zoomAround(next.distance / pinch.current.distance, pinch.current.center, next.center);
      pinch.current = next;
      return;
    }
    if (!gesture.current) return;
    e?.evt?.preventDefault?.();
    continueGesture();
  };

  const handleTouchEnd = (e: any) => {
    const remaining = e?.evt?.touches?.length ?? 0;
    if (pinch.current) {
      if (remaining < 2) {
        pinch.current = null;
        setIsPinching(false);
      }
      return;
    }
    hideBrushRing();
    finishGesture();
    // Konva reports the tap after this event; let it see that this was a pinch.
    if (remaining === 0) setTimeout(() => { wasPinched.current = false; }, 0);
  };

  // ---- Keyboard ----
  const nudgeStep = activeMap?.gridEnabled && activeMap.gridCellSize > 0 ? activeMap.gridCellSize : 50;
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (event) => {
    if (isTypingTarget(event.target)) return;
    if (event.key === 'Escape') {
      if (gesture.current) cancelGesture();
      else clearSelection();
      return;
    }
    if (hasModifier(event)) return;
    if (event.code === 'Space') {
      // Space on a focused button presses that button.
      if (event.target instanceof HTMLElement && event.target.closest('button, a, input, select, summary')) return;
      event.preventDefault();
      if (!event.repeat && !gesture.current) setIsSpaceHeld(true);
      return;
    }
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const direction = arrows[event.key];
    if (direction) {
      const step = event.shiftKey ? 5 : nudgeStep;
      if (!(event.target instanceof HTMLInputElement) && nudge(direction[0] * step, direction[1] * step)) {
        event.preventDefault();
      }
      return;
    }
    const { viewportScale: scale } = useMapStore.getState();
    if (event.key === '+' || event.key === '=') zoomTo(scale * 1.25);
    else if (event.key === '-' || event.key === '_') zoomTo(scale / 1.25);
    else if (event.key === '0') handleFitToView();
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyHandler.current(event);
    const onKeyUp = (event: KeyboardEvent) => { if (event.code === 'Space') setIsSpaceHeld(false); };
    const onBlur = () => setIsSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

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
  // In quarter steps, so zooming re-renders the labels only now and then.
  const labelScale = Math.min(3, Math.max(1, Math.round(4 / viewportScale) / 4));
  const selectedNpc = useMemo(() => {
    if (selectedTokenType !== 'npc' || !selectedTokenId) return null;
    return currentMapNPCs.find((npc) => npc.id === selectedTokenId) ?? null;
  }, [currentMapNPCs, selectedTokenId, selectedTokenType]);
  const canResizeNpc = isGM || allowPlayersMoveNpcs;
  const selectedNpcSizeIndex = selectedNpc
    ? TOKEN_SIZE_ORDER.indexOf(selectedNpc.size || 'medium')
    : -1;

  // Memoized because zooming and panning render this component constantly
  // while the tokens themselves have not changed.
  const showPlayerTokens = Boolean(activeMap?.showPlayerTokens);
  const tokenItems = useMemo((): TokenProps[] => {
    const shared = (type: TokenType, id: string) => ({
      id, type, gridCellSize, tokenSizeOverrideEnabled, mediumTokenSizePx, isGM,
      isSelected: selectedTokenKeys.includes(tokenKey(type, id)),
      isDraggable: canMoveToken(type, id),
      onSelect: (event: any) => handleTokenSelect(type, id, event),
      onDragStart: () => handleTokenDragStart(type, id),
      onDragMove: moveDrag,
      onDragEnd: (x: number, y: number) => handleTokenDragEnd(type, id, x, y),
    });
    return [
      ...currentMapNPCs.filter((npc) => npc.isVisible || isGM).map((npc): TokenProps => ({
        ...shared('npc', npc.id), name: npc.displayName || 'NPC', imageUrl: npc.tokenUrl,
        x: npc.positionX, y: npc.positionY, size: npc.size || 'medium', isHidden: !npc.isVisible,
        statusRingColor: npc.statusRingColor, conditions: npc.conditions, hp: isGM ? trackedHp(npc.notes) : null,
      })),
      ...(showPlayerTokens ? placedCharacters.map((char): TokenProps => ({
        ...shared('character', char.id), name: char.name, imageUrl: char.tokenUrl,
        x: char.positionX, y: char.positionY, size: char.size || 'medium', isHidden: false,
        statusRingColor: char.statusRingColor, conditions: char.conditions,
        hp: isGM || char.claimedByUsername === username ? trackedHp(char.notes) : null,
      })) : []),
    ];
  }, [
    currentMapNPCs, placedCharacters, showPlayerTokens, gridCellSize, tokenSizeOverrideEnabled, mediumTokenSizePx,
    isGM, username, selectedTokenKeys, canMoveToken, handleTokenSelect, handleTokenDragStart, moveDrag, handleTokenDragEnd,
  ]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full bg-slate-950 overflow-hidden relative"
      // The map handles its own touches; the browser must not scroll or zoom the page.
      style={{ touchAction: 'none', cursor: isSpaceHeld ? 'grab' : hasTool ? 'crosshair' : 'default' }}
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
            draggable={!toolHasPointer && !isPinching}
            onWheel={handleWheel}
            onDragEnd={handleDragEnd}
            onClick={handleBackgroundClick}
            onTap={handleBackgroundClick}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onMouseDown={beginGesture}
            onMouseMove={continueGesture}
            onMouseUp={finishGesture}
            onMouseLeave={() => {
              hideBrushRing();
              finishGesture();
            }}
          >
            {/* The map and its grid: takes no clicks, so the stage is the background */}
            <Layer key={`map-surface-${activeMap.id}`} listening={false}>
              <KonvaImage
                image={mapImage}
                width={activeMap.width}
                height={activeMap.height}
                name="background"
              />
              {activeMap.gridEnabled && (
                <GridOverlay
                  width={activeMap.width}
                  height={activeMap.height}
                  cellSize={gridCellSize}
                  offsetX={activeMap.gridOffsetX}
                  offsetY={activeMap.gridOffsetY}
                  color={activeMap.gridColor}
                />
              )}
            </Layer>

            {/* Drawing layer */}
            <Layer listening={false}>
              <DrawingLayer
                drawings={drawingData}
                isGM={isGM}
                currentDrawing={drawingPreview}
              />
            </Layer>

            {activeMap.effectsEnabled && activeMap.gridEnabled && (
              <MapEffectsLayer
                tiles={activeMap.effectData}
                cellSize={gridCellSize}
                offsetX={activeMap.gridOffsetX}
                offsetY={activeMap.gridOffsetY}
              />
            )}

            <TokenLayer key={activeMap.id} tokens={tokenItems} nameOpacity={session?.tokenOpacity}
              interactionEnabled={!toolHasPointer && !isSpaceHeld} labelScale={labelScale} />

            {/* Fog of war layer */}
            {activeMap.fogEnabled && (
              <Layer listening={false}>
                <FogLayer
                  width={activeMap.width}
                  height={activeMap.height}
                  fogData={activeMap.fogData}
                  defaultState={activeMap.fogDefaultState}
                  isGM={isGM}
                  currentStroke={fogPreview?.points ?? NO_POINTS}
                  currentBrushSize={getFogBrushPixelSize(fogBrushSize)}
                  currentMode={fogToolMode}
                  rectStart={fogPreview?.start}
                  rectEnd={fogPreview?.end}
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
                  Open Maps in the toolbar on the left to add one
                </p>
              ) : (
                <p className="text-slate-500 text-sm">
                  Waiting for the GM to put one on the table…
                </p>
              )}
            </div>
          </div>
        )}

      {activeMap && mapImageStatus === 'failed' && (
        <div role="alert" className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-rose-500/40 bg-slate-950/90 px-5 py-4 text-center text-sm text-slate-200 shadow-2xl">
          The image for “{activeMap.name}” did not load.
          <p className="mt-1 text-xs text-slate-400">Reload the page to try again. Tokens and fog are safe.</p>
        </div>
      )}

      {/* Fog tool indicator */}
      {isFogActive && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-slate-900/90 backdrop-blur-sm rounded-lg px-4 py-2 border border-slate-600">
          <span className="text-slate-100">
            Fog Tool: <span className="font-semibold capitalize">{fogToolMode}</span>
            {' - '}
            <span className="capitalize">{fogToolShape}</span>
          </span>
        </div>
      )}

      {isEffectActive && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-slate-950/50 px-4 py-1.5 backdrop-blur-2xl shadow-2xl text-slate-100 text-xs font-semibold">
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
                    void updateNPCInstanceDetails(selectedNpc.id, { size: nextSize }).then((result) => {
                      if (!result.success) showToast(result.error || 'Unable to resize token', 'error');
                    });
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

      {/* Out of the way while a token is in hand: it would stay at the old spot */}
      {!isTokenHeld && <TokenPopover />}
    </div>
  );
};
