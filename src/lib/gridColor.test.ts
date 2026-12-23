import { describe, expect, it } from 'vitest';
import { formatGridColor, parseGridColor } from './gridColor';

describe('grid colour', () => {
  it('reads the default the database fills in', () => {
    expect(parseGridColor('rgba(0,0,0,0.3)')).toEqual({ hex: '#000000', opacity: 0.3 });
  });
  it('survives a round trip and fits the column', () => {
    const stored = formatGridColor('#ffcc00', 0.5);
    expect(stored.length).toBeLessThanOrEqual(20);
    expect(parseGridColor(stored).hex).toBe('#ffcc00');
    expect(parseGridColor(stored).opacity).toBeCloseTo(0.5, 1);
  });
  it('falls back to a faint black for anything else', () => {
    expect(parseGridColor('papayawhip')).toEqual({ hex: '#000000', opacity: 0.3 });
  });
});
