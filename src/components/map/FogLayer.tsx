import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { Image as KonvaImage, Group, Line, Rect } from 'react-konva';
import type { FogRegion } from '../../types';

interface FogLayerProps {
  width: number;
  height: number;
  fogData: FogRegion[];
  defaultState: 'fogged' | 'revealed';
  isGM: boolean;
  currentStroke: { x: number; y: number }[];
  currentBrushSize: number;
  currentMode: 'reveal' | 'hide' | null;
  rectStart?: { x: number; y: number } | null;
  rectEnd?: { x: number; y: number } | null;
  fogToolShape?: 'brush' | 'rectangle';
}

const isAxisAlignedRect = (points: FogRegion['points']) => {
  if (points.length !== 5) return false;
  const [first, ...rest] = points;
  const last = rest[rest.length - 1];
  if (!last || first.x !== last.x || first.y !== last.y) return false;
  const uniqueX = new Set(points.map((p) => p.x));
  const uniqueY = new Set(points.map((p) => p.y));
  return uniqueX.size === 2 && uniqueY.size === 2;
};

const paintRegion = (ctx: CanvasRenderingContext2D, region: FogRegion) => {
  if (region.points.length < 2) return;
  ctx.globalCompositeOperation = region.type === 'reveal' ? 'destination-out' : 'source-over';
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';

  if (isAxisAlignedRect(region.points)) {
    const xs = region.points.map((p) => p.x);
    const ys = region.points.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    ctx.fillRect(minX, minY, Math.max(...xs) - minX, Math.max(...ys) - minY);
    return;
  }

  ctx.lineWidth = region.brushSize;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(region.points[0].x, region.points[0].y);
  for (let i = 1; i < region.points.length; i++) {
    ctx.lineTo(region.points[i].x, region.points[i].y);
  }
  ctx.stroke();
};

const isSameRegion = (a: FogRegion, b: FogRegion) => {
  if (a === b) return true;
  if (a.type !== b.type || a.brushSize !== b.brushSize || a.points.length !== b.points.length) return false;
  return a.points.every((point, index) => point.x === b.points[index].x && point.y === b.points[index].y);
};

interface FogMask {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  painted: FogRegion[];
}

/**
 * The fog mask for the current strokes. Nearly every change adds one stroke to
 * the end, so that stroke is painted onto the existing mask; anything else
 * (undo, reset, another map) starts again from a fresh canvas.
 */
const composeMask = (
  previous: FogMask | null,
  width: number,
  height: number,
  defaultState: 'fogged' | 'revealed',
  fogData: FogRegion[]
): FogMask | null => {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const key = `${width}x${height}:${defaultState}`;

  if (
    previous?.key === key &&
    previous.painted.length <= fogData.length &&
    previous.painted.every((region, index) => isSameRegion(region, fogData[index]))
  ) {
    if (previous.painted.length === fogData.length) return previous;
    for (const region of fogData.slice(previous.painted.length)) paintRegion(previous.ctx, region);
    // A new object, so the image below knows its canvas has changed.
    return { ...previous, painted: fogData };
  }

  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 4096 / width, 4096 / height);
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(canvas.width / width, canvas.height / height);
  if (defaultState === 'fogged') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
  }
  for (const region of fogData) paintRegion(ctx, region);
  return { key, canvas, ctx, painted: fogData };
};

export const FogLayer = React.memo(function FogLayer({
  width,
  height,
  fogData,
  defaultState,
  isGM,
  currentStroke,
  currentBrushSize,
  currentMode,
  rectStart,
  rectEnd,
  fogToolShape,
}: FogLayerProps) {
  // For GM: show fog as semi-transparent (0.5 opacity)
  // For players: show fog as solid (1.0 opacity)
  const fogOpacity = isGM ? 0.5 : 1;
  const maskRef = useRef<FogMask | null>(null);
  const mask = useMemo(() => {
    maskRef.current = composeMask(maskRef.current, width, height, defaultState, fogData);
    return maskRef.current;
  }, [width, height, fogData, defaultState]);

  // Painting onto the same canvas is invisible to React and Konva alike.
  const imageRef = useRef<any>(null);
  useLayoutEffect(() => {
    imageRef.current?.getLayer?.()?.batchDraw();
  }, [mask]);

  // Live stroke / rect preview while mouse dragging
  const previewElement = useMemo(() => {
    if (!currentMode) return null;

    if (fogToolShape === 'rectangle' && rectStart && rectEnd) {
      const minX = Math.min(rectStart.x, rectEnd.x);
      const minY = Math.min(rectStart.y, rectEnd.y);
      const rectW = Math.abs(rectEnd.x - rectStart.x);
      const rectH = Math.abs(rectEnd.y - rectStart.y);
      const strokeColor = currentMode === 'reveal' ? '#22c55e' : '#ef4444';
      const fillColor = currentMode === 'reveal' ? 'rgba(34, 197, 94, 0.25)' : 'rgba(239, 68, 68, 0.4)';

      return (
        <Rect
          x={minX}
          y={minY}
          width={rectW}
          height={rectH}
          fill={fillColor}
          stroke={strokeColor}
          strokeWidth={2}
          dash={[6, 4]}
          listening={false}
        />
      );
    }

    if (currentStroke.length >= 2) {
      const flatPoints = currentStroke.flatMap((p) => [p.x, p.y]);
      const color = currentMode === 'reveal' ? 'rgba(34, 197, 94, 0.6)' : 'rgba(0, 0, 0, 0.7)';

      return (
        <Line
          points={flatPoints}
          stroke={color}
          strokeWidth={currentBrushSize}
          lineCap="round"
          lineJoin="round"
          listening={false}
        />
      );
    }

    return null;
  }, [currentMode, fogToolShape, rectStart, rectEnd, currentStroke, currentBrushSize]);

  return (
    <Group listening={false}>
      {mask ? (
        <KonvaImage
          ref={imageRef}
          image={mask.canvas}
          width={width}
          height={height}
          opacity={fogOpacity}
          listening={false}
        />
      ) : <Rect width={width} height={height} fill="#000000" opacity={fogOpacity} listening={false} />}
      {previewElement}
    </Group>
  );
});
