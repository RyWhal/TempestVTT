import React, { useEffect, useRef, useState } from 'react';
import { Group, Circle, Text, Image as KonvaImage, Rect, Ring } from 'react-konva';
import useImage from 'use-image';
import { getTokenPixelSize } from '../../lib/tokenSizing';
import type { TokenSize } from '../../types';
import { shouldReduceMotion } from '../../stores/motionStore';
import { useGlidePosition } from './useGlidePosition';
import { conditionGlyph } from '../../lib/conditions';

const LIFT_SCALE = 1.07;

/** The stage's DOM container, where the mouse cursor is set. Absent in tests. */
const stageContainer = (node: any): HTMLElement | null =>
  node?.getStage?.()?.container?.() ?? null;

export interface TokenProps {
  id: string;
  type: 'character' | 'npc';
  name: string;
  imageUrl: string | null;
  x: number;
  y: number;
  size: TokenSize;
  gridCellSize: number;
  tokenSizeOverrideEnabled: boolean;
  mediumTokenSizePx: number | null;
  isSelected: boolean;
  isDraggable: boolean;
  isHidden: boolean;
  isGM: boolean;
  statusRingColor?: string | null;
  isSpotlighted?: boolean;
  onSelect: (event: any) => void;
  onDragStart?: () => void;
  onDragMove?: (x: number, y: number) => void;
  onDragEnd: (x: number, y: number) => void | Promise<void>;
  conditions?: string[];
  /** Set only for viewers allowed to see it: the GM, and players on their own PC. */
  hp?: { hp: number; maxHp: number } | null;
  /** False while a map tool (fog, drawing, effects) owns the pointer. */
  interactive?: boolean;
}

// Color palette for tokens without images
const TOKEN_COLORS = [
  '#3b82f6', // blue
  '#ef4444', // red
  '#22c55e', // green
  '#f59e0b', // amber
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#f97316', // orange
];

const getColorForName = (name: string): string => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return TOKEN_COLORS[Math.abs(hash) % TOKEN_COLORS.length];
};

const MAX_BADGES = 4;

/** Conditions as small badges along the token's upper edge. */
const ConditionBadges: React.FC<{ conditions: string[]; radius: number }> = ({ conditions, radius }) => {
  const badge = Math.max(8, radius * 0.32);
  const labels = conditions.length > MAX_BADGES
    ? [...conditions.slice(0, MAX_BADGES - 1).map(conditionGlyph), `+${conditions.length - MAX_BADGES + 1}`]
    : conditions.map(conditionGlyph);
  const spacing = (badge * 2.1) / radius;
  return (
    <>
      {labels.map((label, index) => {
        const angle = -Math.PI / 2 + (index - (labels.length - 1) / 2) * spacing;
        return (
          <Group key={index} x={radius + Math.cos(angle) * radius} y={radius + Math.sin(angle) * radius}>
            <Circle radius={badge} fill="#0f172a" stroke="#f59e0b" strokeWidth={1.5} />
            <Text x={-badge} y={-badge} width={badge * 2} height={badge * 2} text={label}
              fontSize={badge * 1.15} fill="#fde68a" align="center" verticalAlign="middle" />
          </Group>
        );
      })}
    </>
  );
};

/** A bar across the foot of the token, shown once it has lost any HP. */
const HpBar: React.FC<{ hp: number; maxHp: number; radius: number }> = ({ hp, maxHp, radius }) => {
  const share = Math.max(0, Math.min(1, hp / maxHp));
  const width = radius * 1.6;
  const height = Math.max(5, radius * 0.16);
  const color = share > 0.5 ? '#22c55e' : share > 0.25 ? '#f59e0b' : '#ef4444';
  return (
    <Group x={radius - width / 2} y={radius * 2 - height * 1.4}>
      <Rect width={width} height={height} cornerRadius={height / 2} fill="#0f172a" stroke="#0f172a" strokeWidth={2} />
      <Rect width={width * share} height={height} cornerRadius={height / 2} fill={color} />
    </Group>
  );
};

export const Token: React.FC<TokenProps> = ({
  id,
  type,
  name,
  imageUrl,
  x,
  y,
  size,
  gridCellSize,
  tokenSizeOverrideEnabled,
  mediumTokenSizePx,
  isSelected,
  isDraggable,
  isHidden,
  isGM,
  onSelect,
  statusRingColor,
  conditions,
  hp,
  isSpotlighted,
  onDragStart,
  onDragMove,
  onDragEnd,
  interactive = true,
}) => {
  const groupRef = useRef<any>(null);
  const savedPosition = useRef({ x, y });
  savedPosition.current = { x, y };
  const dragSequence = useRef(0);
  const visualRef = useRef<any>(null);
  const [isLifted, setIsLifted] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [image] = useImage(imageUrl || '');
  // Position is applied here, not as props, so other players' moves can glide.
  const stopGlide = useGlidePosition(groupRef, x, y);

  // Picking a token up lifts it slightly off the table; dropping sets it down.
  const wasLifted = useRef(false);
  useEffect(() => {
    const visual = visualRef.current;
    if (wasLifted.current === isLifted) return;
    wasLifted.current = isLifted;
    if (!visual || typeof visual.scale !== 'function') return;
    const scale = isLifted ? LIFT_SCALE : 1;
    if (typeof visual.to === 'function' && !shouldReduceMotion()) {
      visual.to({ scaleX: scale, scaleY: scale, duration: 0.1 });
    } else {
      visual.scale({ x: scale, y: scale });
    }
  }, [isLifted]);

  const pixelSize = getTokenPixelSize({
    gridCellSize,
    tokenSizeOverrideEnabled,
    mediumTokenSizePx,
    size,
  });
  const radius = pixelSize / 2;
  const color = getColorForName(name);

  // A map tool taking over the pointer (or the token going away) ends the hover
  // without a mouseleave, so the hover ring and cursor are cleared here.
  const hoverContainer = useRef<HTMLElement | null>(null);
  const clearHoverCursor = () => {
    if (hoverContainer.current) hoverContainer.current.style.cursor = '';
    hoverContainer.current = null;
  };
  useEffect(() => {
    if (!interactive) {
      setIsHovered(false);
      clearHoverCursor();
    }
  }, [interactive]);
  useEffect(() => clearHoverCursor, []);

  // Don't render hidden NPCs for non-GMs
  if (isHidden && !isGM) {
    return null;
  }

  const handleDragEnd = async (e: any) => {
    const node = e.target;
    const sequence = ++dragSequence.current;
    setIsLifted(false);
    if (hoverContainer.current) hoverContainer.current.style.cursor = 'grab';
    try {
      await onDragEnd(node.x(), node.y());
    } finally {
      // Konva moves nodes outside React. On failure the props have not changed,
      // so explicitly return to the latest saved position (also for partial drags).
      if (sequence === dragSequence.current) {
        node.position(savedPosition.current);
        node.getLayer()?.batchDraw();
      }
    }
  };

  const handleDragStart = (e: any) => {
    dragSequence.current += 1;
    stopGlide();
    setIsLifted(true);
    hoverContainer.current = stageContainer(e?.target) ?? hoverContainer.current;
    if (hoverContainer.current) hoverContainer.current.style.cursor = 'grabbing';
    onDragStart?.();
  };

  const handleMouseEnter = (e: any) => {
    setIsHovered(true);
    hoverContainer.current = stageContainer(e?.target);
    if (hoverContainer.current) hoverContainer.current.style.cursor = isDraggable ? 'grab' : 'pointer';
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    // Mid-drag the pointer can outrun the token; keep the grabbing cursor.
    if (!isLifted) clearHoverCursor();
  };

  const opacity = isHidden ? 0.4 : 1;

  return (
    <Group
      ref={groupRef}
      name={`token:${type}:${id}`}
      draggable={isDraggable}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onDragMove={onDragMove ? event => onDragMove(event.target.x(), event.target.y()) : undefined}
      onClick={onSelect}
      onTap={onSelect}
      opacity={opacity}
    >
      {/* Offset to the centre so the lift scales around the token's middle. */}
      <Group ref={visualRef} listening={false} x={radius} y={radius} offsetX={radius} offsetY={radius}>
        {/* Soft shadow on the table while the token is in hand */}
        {isLifted && (
          <Ring
            x={radius}
            y={radius + 4}
            innerRadius={0}
            outerRadius={radius}
            fill="rgba(0, 0, 0, 0.35)"
            shadowColor="black"
            shadowBlur={14}
            shadowOpacity={0.7}
          />
        )}

        {/* Hover ring: this is the token you are about to pick up */}
        {isHovered && interactive && !isSelected && !isLifted && (
          <Ring
            x={radius}
            y={radius}
            innerRadius={radius}
            outerRadius={radius + 3}
            fill="rgba(255, 255, 255, 0.45)"
          />
        )}

        {/* Selection ring */}
        {isSelected && (
          <Ring
            x={radius}
            y={radius}
            innerRadius={radius - 2}
            outerRadius={radius + 4}
            fill="rgba(59, 130, 246, 0.5)"
            stroke="#3b82f6"
            strokeWidth={2}
          />
        )}

        {isSpotlighted && (
          <Ring
            x={radius}
            y={radius}
            innerRadius={radius + 4}
            outerRadius={radius + 10}
            fill="rgba(251, 191, 36, 0.35)"
            stroke="#f59e0b"
            strokeWidth={2}
          />
        )}

        {/* Token body */}
        {image ? (
          // Image token
          <Group>
            <Circle
              x={radius}
              y={radius}
              radius={radius}
              fill="#1f2937"
              stroke={isSelected ? '#3b82f6' : '#374151'}
              strokeWidth={2}
            />
            <Group
              clipFunc={(ctx: any) => {
                ctx.arc(radius, radius, radius - 2, 0, Math.PI * 2);
              }}
            >
              <KonvaImage
                image={image}
                x={0}
                y={0}
                width={pixelSize}
                height={pixelSize}
              />
            </Group>
          </Group>
        ) : (
          // Default token (colored circle with initial)
          <Group>
            <Circle
              x={radius}
              y={radius}
              radius={radius}
              fill={color}
              stroke={isSelected ? '#3b82f6' : '#1f2937'}
              strokeWidth={3}
              shadowColor="black"
              shadowBlur={5}
              shadowOpacity={0.3}
            />
            <Text
              x={0}
              y={radius - pixelSize * 0.2}
              width={pixelSize}
              height={pixelSize * 0.5}
              text={name.charAt(0).toUpperCase()}
              fontSize={pixelSize * 0.5}
              fontStyle="bold"
              fill="white"
              align="center"
              verticalAlign="middle"
            />
          </Group>
        )}

        {/* Optional status ring */}
        {statusRingColor && (
          <Ring
            x={radius}
            y={radius}
            innerRadius={radius + 2}
            outerRadius={radius + 8}
            fill={statusRingColor}
            stroke={statusRingColor}
            strokeWidth={1}
            opacity={0.9}
          />
        )}

        {hp && hp.hp < hp.maxHp && <HpBar hp={hp.hp} maxHp={hp.maxHp} radius={radius} />}
        {conditions && conditions.length > 0 && <ConditionBadges conditions={conditions} radius={radius} />}
      </Group>
      {/* The sole interactive shape: no labels, image corners, or decorative rings. */}
      <Circle name="token-hit-area" x={radius} y={radius} radius={radius}
        fill="rgba(0,0,0,0)" strokeEnabled={false} />
    </Group>
  );
};
