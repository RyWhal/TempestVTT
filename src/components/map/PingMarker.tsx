import React, { useEffect, useState } from 'react';
import { Circle, Group, Text } from 'react-konva';
import type { MapPing } from '../../types';
import { usePlayerAccent } from '../../hooks/usePlayerAccents';
import { useReducedMotion } from '../../hooks/useReducedMotion';

interface PingMarkerProps {
  ping: MapPing;
  onComplete: (id: string) => void;
}

export const PingMarker: React.FC<PingMarkerProps> = ({ ping, onComplete }) => {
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
