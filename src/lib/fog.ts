import type { FogRegion, Map } from '../types';

type FogMap = Pick<Map, 'width' | 'height' | 'fogDefaultState'>;

const wholeMap = (map: FogMap, type: FogRegion['type']): FogRegion => ({
  type,
  points: [
    { x: 0, y: 0 },
    { x: map.width, y: 0 },
    { x: map.width, y: map.height },
    { x: 0, y: map.height },
    { x: 0, y: 0 },
  ],
  brushSize: 1,
});

/** Fog that hides nothing. A map that starts clear needs no regions for that. */
export const revealedFog = (map: FogMap): FogRegion[] =>
  map.fogDefaultState === 'fogged' ? [wholeMap(map, 'reveal')] : [];

/** Fog that hides everything. */
export const coveredFog = (map: FogMap): FogRegion[] =>
  map.fogDefaultState === 'fogged' ? [] : [wholeMap(map, 'hide')];
