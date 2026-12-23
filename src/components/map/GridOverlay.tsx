import { memo } from 'react';
import { Shape } from 'react-konva';

interface GridOverlayProps {
  width: number;
  height: number;
  cellSize: number;
  offsetX: number;
  offsetY: number;
  color: string;
}

/** Below this the grid is a solid tint, and at zero the line loop never ends. */
export const MIN_GRID_CELL_SIZE = 4;

/** Line positions across `length`, starting at the first one inside the map. */
export const gridLinePositions = (length: number, cellSize: number, offset: number): number[] => {
  if (!Number.isFinite(cellSize) || cellSize < MIN_GRID_CELL_SIZE) return [];
  const start = ((offset % cellSize) + cellSize) % cellSize;
  const positions: number[] = [];
  for (let position = start; position <= length; position += cellSize) positions.push(position);
  return positions;
};

/** The whole grid is one canvas shape: a node per line made zooming a big map slow. */
export const GridOverlay = memo(function GridOverlay({
  width, height, cellSize, offsetX, offsetY, color,
}: GridOverlayProps) {
  return (
    <Shape
      stroke={color}
      strokeWidth={1}
      listening={false}
      perfectDrawEnabled={false}
      sceneFunc={(context, shape) => {
        context.beginPath();
        for (const x of gridLinePositions(width, cellSize, offsetX)) {
          context.moveTo(x, 0);
          context.lineTo(x, height);
        }
        for (const y of gridLinePositions(height, cellSize, offsetY)) {
          context.moveTo(0, y);
          context.lineTo(width, y);
        }
        context.strokeShape(shape);
      }}
    />
  );
});
