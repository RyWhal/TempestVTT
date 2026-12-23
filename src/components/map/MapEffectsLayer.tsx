import { memo, useEffect, useRef } from 'react';
import { Layer, Shape } from 'react-konva';
import type Konva from 'konva';
import { Animation } from 'konva/lib/Animation';
import type { MapEffectTile } from '../../types';
import { paintEffectTile } from './effectPainter';
import { useReducedMotion } from '../../hooks/useReducedMotion';

interface MapEffectsLayerProps {
  tiles: MapEffectTile[];
  cellSize: number;
  offsetX: number;
  offsetY: number;
}

const FRAME_MS = 50;

/**
 * Every effect tile on one canvas shape, animated by Konva without going
 * through React. Tiles outside the view are skipped.
 */
export const MapEffectsLayer = memo(function MapEffectsLayer({ tiles, cellSize, offsetX, offsetY }: MapEffectsLayerProps) {
  const shapeRef = useRef<Konva.Shape | null>(null);
  const pulse = useRef(0);
  const reducedMotion = useReducedMotion();
  const hasTiles = tiles.length > 0;

  useEffect(() => {
    if (!hasTiles || reducedMotion) return;
    let lastDrawn = -Infinity;
    const animation = new Animation((frame) => {
      const time = frame?.time ?? 0;
      if (time - lastDrawn < FRAME_MS) return false;
      lastDrawn = time;
      pulse.current = time / 40;
      return undefined;
    }, shapeRef.current?.getLayer());
    animation.start();
    return () => { animation.stop(); };
  }, [hasTiles, reducedMotion]);

  return (
    <Layer listening={false}>
      <Shape
        ref={shapeRef}
        listening={false}
        perfectDrawEnabled={false}
        // A new function per tile set is what tells Konva to redraw.
        sceneFunc={(context, shape) => {
          const stage = shape.getStage();
          if (!stage || cellSize <= 0) return;
          const scale = stage.scaleX() || 1;
          const left = -stage.x() / scale - cellSize;
          const top = -stage.y() / scale - cellSize;
          const right = left + stage.width() / scale + cellSize * 2;
          const bottom = top + stage.height() / scale + cellSize * 2;
          const ctx = context as unknown as CanvasRenderingContext2D;
          for (const tile of tiles) {
            const x = offsetX + tile.gridX * cellSize;
            const y = offsetY + tile.gridY * cellSize;
            if (x < left || y < top || x > right || y > bottom) continue;
            ctx.save();
            ctx.translate(x, y);
            paintEffectTile(ctx, tile, cellSize, pulse.current);
            ctx.restore();
          }
        }}
      />
    </Layer>
  );
});
