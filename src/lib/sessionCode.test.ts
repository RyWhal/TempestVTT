import { describe, expect, it } from 'vitest';
import { generateSessionCode, isValidSessionCodeFormat, normalizeSessionCode } from './sessionCode';

describe('session codes', () => {
  it('generates codes in the XXXX-XXXX format from the unambiguous alphabet', () => {
    const codes = Array.from({ length: 200 }, generateSessionCode);
    for (const code of codes) {
      expect(isValidSessionCodeFormat(code)).toBe(true);
      expect(code).not.toMatch(/[01IO]/);
    }
    // 32^8 possibilities: 200 draws from a working CSPRNG do not collide.
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('normalizes pasted codes', () => {
    expect(normalizeSessionCode('abcd efgh')).toBe('ABCD-EFGH');
    expect(normalizeSessionCode('abcd-efgh')).toBe('ABCD-EFGH');
  });
});
