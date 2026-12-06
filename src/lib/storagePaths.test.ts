import { describe, expect, it } from 'vitest';
import { getOwnedStoragePath } from './storagePaths';

const base = 'https://project.supabase.co/storage/v1/object/public';

describe('getOwnedStoragePath', () => {
  it('returns the object path for a file uploaded by this session', () => {
    expect(getOwnedStoragePath('maps', `${base}/maps/session-1/abc.png`, 'session-1/')).toBe('session-1/abc.png');
    expect(getOwnedStoragePath('tokens', `${base}/tokens/npcs/session-1/abc.png?v=2`, 'npcs/session-1/'))
      .toBe('npcs/session-1/abc.png');
  });

  it('refuses shared library assets and files from other sessions', () => {
    expect(getOwnedStoragePath('maps', `${base}/maps/global/abc.png`, 'session-1/')).toBeNull();
    expect(getOwnedStoragePath('maps', `${base}/maps/session-2/abc.png`, 'session-1/')).toBeNull();
    expect(getOwnedStoragePath('tokens', `${base}/tokens/global/abc.png`, 'characters/session-1/')).toBeNull();
  });

  it('refuses URLs outside the bucket, traversal and empty input', () => {
    expect(getOwnedStoragePath('maps', `${base}/tokens/session-1/abc.png`, 'session-1/')).toBeNull();
    expect(getOwnedStoragePath('maps', `${base}/maps/session-1/../global/abc.png`, 'session-1/')).toBeNull();
    expect(getOwnedStoragePath('maps', 'https://example.com/abc.png', 'session-1/')).toBeNull();
    expect(getOwnedStoragePath('maps', null, 'session-1/')).toBeNull();
    expect(getOwnedStoragePath('maps', `${base}/maps/session-1/`, 'session-1/')).toBeNull();
  });
});
