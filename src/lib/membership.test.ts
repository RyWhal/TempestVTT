import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getSession, signInAnonymously, rpc, from } = vi.hoisted(() => ({
  getSession: vi.fn(), signInAnonymously: vi.fn(), rpc: vi.fn(), from: vi.fn(),
}));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession, signInAnonymously }, rpc, from } }));

const load = () => import('./membership');

describe('membership', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    getSession.mockResolvedValue({ data: { session: null } });
    signInAnonymously.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('signs in once and joins with the code', async () => {
    const { enterTable } = await load();
    expect(await enterTable('ABCD-2345', 'Kaladin')).toBeNull();
    expect(await enterTable('ABCD-2345', 'Kaladin')).toBeNull();
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('join_table', { p_code: 'ABCD-2345', p_username: 'Kaladin' });
  });

  it('keeps an earlier sign-in', async () => {
    getSession.mockResolvedValue({ data: { session: { user: {} } } });
    const { ensureSignedIn } = await load();
    await ensureSignedIn();
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it('carries on when anonymous sign-ins are turned off, and asks only once', async () => {
    signInAnonymously.mockResolvedValue({ error: { code: 'anonymous_provider_disabled', message: 'off' } });
    const { ensureSignedIn } = await load();
    expect(await ensureSignedIn()).toBeNull();
    expect(await ensureSignedIn()).toBeNull();
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('reports a rate limit and tries again next time', async () => {
    signInAnonymously.mockResolvedValueOnce({ error: { status: 429, message: 'slow down' } });
    const { ensureSignedIn } = await load();
    expect(await ensureSignedIn()).toMatch(/too many people/i);
    expect(await ensureSignedIn()).toBeNull();
  });

  it('draws another code when one is taken', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'duplicate' } })
      .mockResolvedValueOnce({ data: { id: 's1' }, error: null });
    const { createTable } = await load();
    expect(await createTable('Table', 'Dalinar')).toEqual({ session: { id: 's1' } });
    expect(rpc.mock.calls[0][1].p_code).not.toBe(rpc.mock.calls[1][1].p_code);
  });

  it.each(['PGRST202', '42501'])('falls back to the old way on %s', async (code) => {
    rpc.mockResolvedValue({ data: null, error: { code, message: 'no' } });
    const { createTable } = await load();
    expect(await createTable('Table', 'Dalinar')).toBeNull();
  });
});
