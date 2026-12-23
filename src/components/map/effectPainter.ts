import type { MapEffectTile } from '../../types';
import { MAP_EFFECTS } from '../../lib/mapDecor';

type Context = CanvasRenderingContext2D;

const glyphs = new Map(MAP_EFFECTS.map((effect) => [effect.type, effect.glyph]));

const fract = (value: number) => value - Math.floor(value);
const seeded = (seed: number, salt: number) => fract(Math.sin(seed * 12.9898 + salt * 78.233) * 43758.5453);
/** A sine wave between 0 and 1. */
const wave = (value: number) => (Math.sin(value) + 1) / 2;

const tint = (ctx: Context, size: number, color: string, alpha: number) => {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
};

const disc = (ctx: Context, x: number, y: number, radius: number, color: string, alpha: number) => {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, radius), 0, Math.PI * 2);
  ctx.fill();
};

const ring = (ctx: Context, x: number, y: number, radius: number, color: string, width: number, alpha: number) => {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, radius), 0, Math.PI * 2);
  ctx.stroke();
};

/** Trace a regular polygon, or a star when an inner radius is given. */
const polygon = (ctx: Context, x: number, y: number, sides: number, radius: number, rotation: number, inner?: number) => {
  const points = inner === undefined ? sides : sides * 2;
  ctx.beginPath();
  for (let i = 0; i < points; i += 1) {
    const reach = inner !== undefined && i % 2 === 1 ? inner : radius;
    const angle = rotation + (i / points) * Math.PI * 2 - Math.PI / 2;
    const px = x + Math.cos(angle) * reach;
    const py = y + Math.sin(angle) * reach;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
};

const painters: Record<MapEffectTile['type'], (ctx: Context, size: number, seed: number, pulse: number) => void> = {
  fire: (ctx, size, seed, pulse) => {
    const t = pulse * 0.04;
    tint(ctx, size, '#7c2d12', 0.18);
    for (let i = 0; i < 7; i += 1) {
      const sway = Math.sin(t + i + seed) * size * 0.12;
      const flame = size * (0.25 + seeded(seed, i + 3) * 0.35);
      ctx.globalAlpha = 0.22 + wave(t * 1.4 + i) * 0.45;
      ctx.fillStyle = i % 2 === 0 ? '#fb923c' : '#facc15';
      ctx.beginPath();
      ctx.moveTo(size * 0.5 + sway, size * 0.92);
      ctx.lineTo(size * (0.35 + seeded(seed, i + 12) * 0.3), size * 0.92 - flame);
      ctx.lineTo(size * (0.375 + seeded(seed, i + 16) * 0.25), size * 0.92);
      ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 10; i += 1) {
      const rise = (t * 15 + i * 13) % size;
      disc(ctx, seeded(seed, i + 30) * size, size - rise,
        Math.max(1.2, size * (0.015 + seeded(seed, i + 41) * 0.03)), '#fde68a', 0.25 + seeded(seed, i + 40) * 0.55);
    }
  },
  poison: (ctx, size, seed, pulse) => {
    const t = pulse * 0.03;
    tint(ctx, size, '#365314', 0.2);
    for (let i = 0; i < 8; i += 1) {
      const wobble = Math.sin(t + i) * size * 0.05;
      disc(ctx, seeded(seed, i + 50) * size + wobble, seeded(seed, i + 55) * size - wobble,
        size * (0.08 + seeded(seed, i + 60) * 0.12), '#84cc16', 0.15 + wave(t * 1.8 + i) * 0.45);
    }
    ctx.fillStyle = '#bef264';
    for (let i = 0; i < 5; i += 1) {
      ctx.globalAlpha = 0.1 + wave(t * 2 + i) * 0.25;
      polygon(ctx, seeded(seed, i + 70) * size, seeded(seed, i + 75) * size, 6, size * 0.09,
        ((pulse * 1.8 + i * 67) * Math.PI) / 180, size * 0.03);
      ctx.fill();
    }
  },
  water: (ctx, size, seed, pulse) => {
    const t = pulse * 0.02;
    tint(ctx, size, '#0c4a6e', 0.2);
    for (let i = 0; i < 4; i += 1) {
      const progress = fract(t * 0.45 + i * 0.22 + seeded(seed, i + 80));
      ring(ctx, size / 2, size / 2, size * (0.12 + progress * 0.38), '#7dd3fc',
        Math.max(1, size * 0.03 * (1 - progress)), 0.1 + (1 - progress) * 0.35);
    }
    for (let i = 0; i < 9; i += 1) {
      disc(ctx, seeded(seed, i + 90) * size, seeded(seed, i + 95) * size,
        size * (0.02 + seeded(seed, i + 100) * 0.05), '#e0f2fe', 0.18 + wave(t * 2.2 + i) * 0.45);
    }
  },
  ice: (ctx, size, seed, pulse) => {
    const t = pulse * 0.015;
    tint(ctx, size, '#1e3a8a', 0.18);
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 6; i += 1) {
      ctx.globalAlpha = 0.08 + wave(t * 2 + i) * 0.28;
      ctx.fillStyle = '#93c5fd';
      ctx.strokeStyle = '#dbeafe';
      polygon(ctx, size * (0.2 + seeded(seed, i + 110) * 0.6), size * (0.2 + seeded(seed, i + 116) * 0.6), 6,
        size * (0.08 + seeded(seed, i + 123) * 0.1), ((pulse * 0.8 + i * 43) * Math.PI) / 180);
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#eff6ff';
    ctx.beginPath();
    ctx.moveTo(size * 0.15, size * 0.5);
    ctx.lineTo(size * 0.85, size * 0.5);
    ctx.moveTo(size * 0.5, size * 0.15);
    ctx.lineTo(size * 0.5, size * 0.85);
    ctx.stroke();
  },
  arcane: (ctx, size, _seed, pulse) => {
    const t = pulse * 0.02;
    const center = size / 2;
    tint(ctx, size, '#3b0764', 0.2);
    ring(ctx, center, center, size * 0.35, '#e9d5ff', 1.6, 0.35);
    ring(ctx, center, center, size * (0.2 + wave(t * 2) * 0.14), '#c084fc', 2, 0.45);
    for (let i = 0; i < 7; i += 1) {
      const angle = t * 2.5 + i * ((Math.PI * 2) / 7);
      disc(ctx, center + Math.cos(angle) * size * 0.32, center + Math.sin(angle) * size * 0.32,
        size * 0.045, '#f5d0fe', 0.25 + wave(t * 3 + i) * 0.4);
    }
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#f5d0fe';
    ctx.lineWidth = 1.2;
    polygon(ctx, center, center, 8, size * 0.16, ((pulse * 1.5) * Math.PI) / 180, size * 0.07);
    ctx.stroke();
  },
  darkness: (ctx, size, seed, pulse) => {
    const t = pulse * 0.025;
    tint(ctx, size, '#030712', 0.42);
    for (let i = 0; i < 7; i += 1) {
      disc(ctx, size * (0.2 + seeded(seed, i + 140) * 0.6) + Math.sin(t + i) * size * 0.07,
        size * (0.2 + seeded(seed, i + 145) * 0.6) + Math.cos(t * 1.4 + i) * size * 0.07,
        size * (0.14 + seeded(seed, i + 150) * 0.16), '#111827', 0.14 + wave(t * 1.9 + i) * 0.3);
    }
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i += 1) {
      ctx.globalAlpha = 0.2 + wave(t * 2 + i) * 0.22;
      ctx.beginPath();
      ctx.moveTo(size * seeded(seed, i + 160), size * seeded(seed, i + 165));
      ctx.quadraticCurveTo(size * seeded(seed, i + 170), size * seeded(seed, i + 175),
        size * seeded(seed, i + 180), size * seeded(seed, i + 185));
      ctx.stroke();
    }
  },
};

/**
 * Paint one tile with its top-left corner at the origin. `pulse` counts 40 ms
 * steps; a fixed value gives a still picture for reduced motion.
 */
export const paintEffectTile = (ctx: Context, tile: MapEffectTile, size: number, pulse: number) => {
  const paint = painters[tile.type];
  if (!paint) return;
  paint(ctx, size, tile.seed, pulse);
  ctx.globalAlpha = 0.28 + wave(pulse * 0.03 + tile.seed) * 0.34;
  ctx.fillStyle = '#ffffff';
  ctx.font = `${size * 0.46}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyphs.get(tile.type) ?? '', size / 2, size / 2);
};

/** Every grid square on the straight line from one square to another. */
export const cellsBetween = (from: { x: number; y: number }, to: { x: number; y: number }) => {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  return Array.from({ length: steps + 1 }, (_, step) => ({
    x: Math.round(from.x + ((to.x - from.x) * step) / (steps || 1)),
    y: Math.round(from.y + ((to.y - from.y) * step) / (steps || 1)),
  }));
};
