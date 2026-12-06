import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useMapStore } from '../../stores/mapStore';
import { usePlayerAccent } from '../../hooks/usePlayerAccents';
import type { MapPing } from '../../types';
import { getEdgeArrow, type Box } from './pingEdge';

const EdgeArrow: React.FC<{ ping: MapPing; x: number; y: number; angle: number }> = ({ ping, x, y, angle }) => {
  const accent = usePlayerAccent(ping.username);
  return (
    <div
      className="absolute"
      style={{ left: x, top: y, transform: 'translate(-50%, -50%)' }}
      title={ping.username ? `${ping.username} pinged off screen` : 'Ping off screen'}
      data-testid="ping-edge-arrow"
    >
      <div
        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-slate-950/70 shadow-lg backdrop-blur animate-soft-pulse"
        style={{ boxShadow: `0 0 14px ${accent}66` }}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" style={{ transform: `rotate(${angle}rad)` }} aria-hidden="true">
          <path d="M5 12h12M12 6l6 6-6 6" fill="none" stroke={accent} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
};

/**
 * When someone pings a spot that is off this player's screen, a small arrow on
 * the nearest edge points toward it. The view itself never moves.
 */
export const PingEdgeArrows: React.FC<{ drawerOpen: boolean }> = ({ drawerOpen }) => {
  const { pings, activeMapId, scale, offsetX, offsetY } = useMapStore(
    useShallow((state) => ({
      pings: state.pings,
      activeMapId: state.activeMap?.id ?? null,
      scale: state.viewportScale,
      offsetX: state.viewportX,
      offsetY: state.viewportY,
    }))
  );
  const areaRef = useRef<HTMLDivElement>(null);
  const safeRef = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<{ visible: Box; safe: Box; avoid: Box[] } | null>(null);
  const hasPings = pings.some((ping) => ping.mapId === activeMapId);

  useEffect(() => {
    if (!hasPings) return;
    const measure = () => {
      const area = areaRef.current;
      const safe = safeRef.current;
      if (!area || !safe) return;
      const safeBox: Box = {
        left: safe.offsetLeft,
        top: safe.offsetTop,
        right: safe.offsetLeft + safe.offsetWidth,
        bottom: safe.offsetTop + safe.offsetHeight,
      };
      // Floating map controls (the zoom panel) that an arrow should not cover.
      const origin = area.getBoundingClientRect();
      const margin = 22;
      const avoid = Array.from(document.querySelectorAll<HTMLElement>('[data-map-controls]')).map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left - origin.left - margin,
          top: rect.top - origin.top - margin,
          right: rect.right - origin.left + margin,
          bottom: rect.bottom - origin.top + margin,
        };
      });
      setBoxes({
        // The open drawer covers the right of the board; a ping under it is not visible.
        visible: { left: 0, top: 0, right: drawerOpen ? safeBox.right : area.offsetWidth, bottom: area.offsetHeight },
        safe: safeBox,
        avoid,
      });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [hasPings, drawerOpen]);

  if (!hasPings) return null;

  return (
    <div ref={areaRef} className="pointer-events-none absolute inset-0 z-10">
      <div
        ref={safeRef}
        className={`absolute bottom-6 left-[4.75rem] top-16 ${drawerOpen ? 'right-[22rem] 2xl:right-[26rem]' : 'right-6'}`}
      />
      {boxes &&
        pings
          .filter((ping) => ping.mapId === activeMapId)
          .map((ping) => {
            const arrow = getEdgeArrow(
              { x: ping.x * scale + offsetX, y: ping.y * scale + offsetY },
              boxes.visible,
              boxes.safe,
              boxes.avoid
            );
            return arrow ? <EdgeArrow key={ping.id} ping={ping} {...arrow} /> : null;
          })}
    </div>
  );
};
