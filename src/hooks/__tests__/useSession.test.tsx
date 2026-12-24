import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSessionLoadQueueForTests, runDedupedSessionLoad, useSession } from '../useSession';
import { useSessionStore } from '../../stores/sessionStore';
import type { Session } from '../../types';
import { ensureSignedIn, enterTable } from '../../lib/membership';

const { fromMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
}));

vi.mock('../../lib/membership', () => ({
  ensureSignedIn: vi.fn().mockResolvedValue(null),
  enterTable: vi.fn().mockResolvedValue(null),
  createTable: vi.fn().mockResolvedValue(null),
  leaveTable: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: fromMock,
  },
}));

vi.mock('../../lib/sessionCode', () => ({
  generateSessionCode: () => 'ABCD12',
}));

describe('useSession.createSession', () => {
  beforeEach(() => {
    fromMock.mockReset();
    resetSessionLoadQueueForTests();
    useSessionStore.getState().clearSession();
  });

  it('can create a session without activating it in the session store', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'sessions') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({ data: null, error: null }),
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'session_001',
                  code: 'ABCD12',
                  name: 'Shared Table',
                  current_gm_username: 'DungeonMaster',
                  current_scene: null,
                  grid_settings: {},
                  permissions: {},
                  allow_players_rename_npcs: false,
                  allow_players_move_npcs: false,
                  enable_initiative_phase: false,
                  enable_plot_dice: false,
                  allow_players_drawings: false,
                  created_at: '2026-03-30T12:00:00.000Z',
                  updated_at: '2026-03-30T12:00:00.000Z',
                  active_map_id: null,
                  notepad_content: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === 'session_players') {
        return {
          insert: vi.fn().mockResolvedValue({ error: null }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    let createSession:
      | ((
          sessionName: string,
          username: string,
          options?: { activateSession?: boolean }
        ) => Promise<unknown>)
      | null = null;
    const Harness = () => {
      createSession = useSession().createSession;
      return null;
    };

    renderToString(<Harness />);

    if (!createSession) {
      throw new Error('Harness did not initialize useSession');
    }

    const createSessionFn = createSession as (
      sessionName: string,
      username: string,
      options?: { activateSession?: boolean }
    ) => Promise<unknown>;
    const createResult = await createSessionFn('Shared Table', 'DungeonMaster', {
      activateSession: false,
    });

    expect(createResult).toMatchObject({
      success: true,
      code: 'ABCD12',
      session: {
        id: 'session_001',
        code: 'ABCD12',
        name: 'Shared Table',
      },
      currentUser: {
        username: 'DungeonMaster',
        characterId: null,
        isGm: true,
      },
    });
    expect(useSessionStore.getState().session).toBeNull();
    expect(useSessionStore.getState().currentUser).toBeNull();
  });

  const renderSession = () => {
    let hook: ReturnType<typeof useSession> | null = null;
    const Harness = () => {
      hook = useSession();
      return null;
    };
    renderToString(<Harness />);
    return hook as unknown as ReturnType<typeof useSession>;
  };
  /** A query whose every step chains and whose end resolves to `result`. */
  const query = (result: { data: unknown; error: unknown }) => {
    const chain: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    for (const step of ['select', 'eq', 'order', 'insert', 'update', 'single', 'maybeSingle']) chain[step] = () => chain;
    return chain;
  };
  const row = { id: 's9', code: 'JOIN12', name: 'Open Table', current_gm_username: 'Goober' };

  it('still joins an open table when signing in fails', async () => {
    vi.mocked(enterTable).mockResolvedValueOnce('Too many people have joined');
    fromMock.mockImplementation((table: string) =>
      query({ data: table === 'sessions' ? row : { id: 'p9', is_gm: true }, error: null }));
    expect(await renderSession().joinSession('JOIN12', 'Goober', { hydrateSession: false })).toEqual({ success: true });
  });

  it('says why signing in failed when the table cannot be reached', async () => {
    vi.mocked(enterTable).mockResolvedValueOnce('Too many people have joined');
    fromMock.mockImplementation(() => query({ data: null, error: { message: 'no rows' } }));
    const result = await renderSession().joinSession('JOIN12', 'Goober', { hydrateSession: false });
    expect(result).toEqual({ success: false, error: 'Too many people have joined' });
  });

  it('says why signing in failed when a table cannot be made', async () => {
    vi.mocked(ensureSignedIn).mockResolvedValueOnce('Too many people have joined');
    fromMock.mockImplementation(() => query({ data: null, error: { message: 'row-level security' } }));
    const result = await renderSession().createSession('Table', 'Goober', { activateSession: false });
    expect(result).toMatchObject({ success: false, error: 'Too many people have joined' });
  });

  it('can join a session without blocking on the full hydration query fanout', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'sessions') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: {
              id: 'session_002',
              code: 'JOIN12',
              name: 'Shared Table',
              current_gm_username: 'Goober',
              current_scene: null,
              grid_settings: {},
              permissions: {},
              allow_players_rename_npcs: false,
              allow_players_move_npcs: false,
              enable_initiative_phase: false,
              enable_plot_dice: false,
              allow_players_drawings: false,
              created_at: '2026-04-01T10:00:00.000Z',
              updated_at: '2026-04-01T10:00:00.000Z',
              active_map_id: null,
              notepad_content: null,
            },
            error: null,
          }),
        };
      }

      if (table === 'session_players') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: {
              id: 'player_002',
              is_gm: true,
              character_id: null,
            },
            error: null,
          }),
          update: vi.fn().mockReturnThis(),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    let joinSession:
      | ((
          code: string,
          username: string,
          options?: { hydrateSession?: boolean }
        ) => Promise<{ success: boolean; error?: string }>)
      | null = null;
    const Harness = () => {
      joinSession = useSession().joinSession;
      return null;
    };

    renderToString(<Harness />);

    if (!joinSession) {
      throw new Error('Harness did not initialize useSession');
    }

    const joinSessionFn = joinSession as (
      code: string,
      username: string,
      options?: { hydrateSession?: boolean }
    ) => Promise<{ success: boolean; error?: string }>;
    const result = await joinSessionFn('JOIN12', 'Goober', { hydrateSession: false });

    expect(result).toEqual({ success: true });
    expect(fromMock.mock.calls.map((call) => call[0])).not.toContain('maps');
    expect(useSessionStore.getState().session).toMatchObject({
      id: 'session_002',
      code: 'JOIN12',
    });
    expect(useSessionStore.getState().currentUser).toMatchObject({
      username: 'Goober',
      isGm: true,
    });
  });

  it('dedupes overlapping session hydrations for the same session and load profile', async () => {
    let resolveMaps: ((value: { data: []; error: null }) => void) | null = null;
    const mapsOrderMock = vi.fn(
      () =>
        new Promise<{ data: []; error: null }>((resolve) => {
          resolveMaps = resolve;
        })
    );
    const mapSelectMock = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        order: mapsOrderMock,
      }),
    });

    fromMock.mockImplementation((table: string) => {
      if (table === 'maps') {
        return {
          select: mapSelectMock,
        };
      }

      if (table === 'sessions') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { active_map_id: null },
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === 'characters') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }

      if (table === 'session_players') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    let loadSessionData: ((sessionId: string) => Promise<void>) | null = null;
    const Harness = () => {
      loadSessionData = useSession().loadSessionData;
      return null;
    };

    renderToString(<Harness />);

    if (!loadSessionData) {
      throw new Error('Harness did not initialize useSession');
    }

    const loadSessionDataFn = loadSessionData as (sessionId: string) => Promise<void>;
    const firstLoad = loadSessionDataFn('session_001');
    const secondLoad = loadSessionDataFn('session_001');

    expect(mapsOrderMock).toHaveBeenCalledTimes(1);

    const resolveMapsFn = resolveMaps as ((value: { data: []; error: null }) => void) | null;
    resolveMapsFn?.({ data: [], error: null });
    await Promise.all([firstLoad, secondLoad]);

    expect(mapSelectMock).toHaveBeenCalledTimes(1);
  });

  it('hydrates core table state without eagerly loading chat, initiative, or npc library data', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'maps') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        };
      }

      if (table === 'sessions') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { active_map_id: null },
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === 'characters' || table === 'session_players' || table === 'character_map_placements') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    let loadSessionData: ((sessionId: string) => Promise<void>) | null = null;
    const Harness = () => {
      loadSessionData = useSession().loadSessionData;
      return null;
    };

    renderToString(<Harness />);

    if (!loadSessionData) {
      throw new Error('Harness did not initialize useSession');
    }

    const loadSessionDataFn = loadSessionData as (sessionId: string) => Promise<void>;
    await loadSessionDataFn('session_001');

    const requestedTables = fromMock.mock.calls.map((call) => call[0]);
    expect(requestedTables).toContain('maps');
    expect(requestedTables).toContain('characters');
    expect(requestedTables).toContain('session_players');
    expect(requestedTables).not.toContain('npc_templates');
    expect(requestedTables).not.toContain('chat_messages');
    expect(requestedTables).not.toContain('dice_rolls');
    expect(requestedTables).not.toContain('initiative_entries');
    expect(requestedTables).not.toContain('initiative_roll_logs');
    expect(requestedTables).not.toContain('shared_assets');
  });

  it('hydrates full session settings during core data load', async () => {
    useSessionStore.getState().setSession({
      id: 'session_001',
      code: 'ABCD12',
      name: 'Persisted Session',
    } as Partial<Session> as Session);

    fromMock.mockImplementation((table: string) => {
      if (table === 'maps') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        };
      }

      if (table === 'sessions') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'session_001',
                  code: 'ABCD12',
                  name: 'Hydrated Session',
                  current_gm_username: 'Goober',
                  allow_players_rename_npcs: false,
                  allow_players_rename_pcs: false,
                  allow_players_move_npcs: false,
                  enable_initiative_phase: false,
                  enable_plot_dice: true,
                  allow_players_drawings: false,
                  created_at: '2026-04-01T10:00:00.000Z',
                  updated_at: '2026-04-01T10:00:00.000Z',
                  active_map_id: null,
                  notepad_content: '',
                },
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === 'characters' || table === 'session_players' || table === 'character_map_placements') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    let loadSessionData: ((sessionId: string) => Promise<void>) | null = null;
    const Harness = () => {
      loadSessionData = useSession().loadSessionData;
      return null;
    };

    renderToString(<Harness />);

    if (!loadSessionData) {
      throw new Error('Harness did not initialize useSession');
    }

    const loadSessionDataFn = loadSessionData as (sessionId: string) => Promise<void>;
    await loadSessionDataFn('session_001');

    expect(useSessionStore.getState().session).toMatchObject({
      id: 'session_001',
      name: 'Hydrated Session',
      enablePlotDice: true,
      enableInitiativePhase: false,
      allowPlayersDrawings: false,
    });
  });

  it('loads deferred chat, initiative, and npc library data only when requested', async () => {
    useSessionStore.setState({
      session: { id: 'session_001' } as Session,
      currentUser: { username: 'GM', characterId: null, isGm: true },
    });
    fromMock.mockImplementation((table: string) => {
      if (table === 'chat_messages' || table === 'dice_rolls' || table === 'initiative_roll_logs') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: [], error: null }),
              }),
            }),
          }),
        };
      }

      if (table === 'initiative_entries') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        };
      }

      if (table === 'npc_templates') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    let loadChatData: ((sessionId?: string) => Promise<void>) | null = null;
    let loadInitiativeData: ((sessionId?: string) => Promise<void>) | null = null;
    let loadNpcTemplateData: ((sessionId?: string) => Promise<void>) | null = null;
    const Harness = () => {
      const sessionApi = useSession();
      loadChatData = sessionApi.loadChatData;
      loadInitiativeData = sessionApi.loadInitiativeData;
      loadNpcTemplateData = sessionApi.loadNpcTemplateData;
      return null;
    };

    renderToString(<Harness />);

    if (!loadChatData || !loadInitiativeData || !loadNpcTemplateData) {
      throw new Error('Harness did not initialize deferred session loaders');
    }

    const loadChatDataFn = loadChatData as (sessionId?: string) => Promise<void>;
    const loadInitiativeDataFn = loadInitiativeData as (sessionId?: string) => Promise<void>;
    const loadNpcTemplateDataFn = loadNpcTemplateData as (sessionId?: string) => Promise<void>;

    await loadChatDataFn('session_001');
    await loadInitiativeDataFn('session_001');
    await loadNpcTemplateDataFn('session_001');

    const requestedTables = fromMock.mock.calls.map((call) => call[0]);
    expect(requestedTables).toContain('chat_messages');
    expect(requestedTables).toContain('dice_rolls');
    expect(requestedTables).toContain('initiative_entries');
    expect(requestedTables).toContain('initiative_roll_logs');
    expect(requestedTables).toContain('npc_templates');
    expect(requestedTables).not.toContain('maps');
  });

  it('queues a follow-up load when another request arrives during an in-flight load', async () => {
    const callOrder: string[] = [];
    let releaseFirstLoad: (() => void) | null = null;

    const loader = vi.fn(async () => {
      callOrder.push(`start:${loader.mock.calls.length}`);
      if (loader.mock.calls.length === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstLoad = resolve;
        });
      }
      callOrder.push(`end:${loader.mock.calls.length}`);
    });

    const firstLoad = runDedupedSessionLoad('core:session_001', loader, {
      rerunIfRequested: true,
    });
    const secondLoad = runDedupedSessionLoad('core:session_001', loader, {
      rerunIfRequested: true,
    });

    expect(loader).toHaveBeenCalledTimes(1);

    const releaseFirstLoadFn = releaseFirstLoad as (() => void) | null;
    releaseFirstLoadFn?.();
    await Promise.all([firstLoad, secondLoad]);
    await Promise.resolve();

    expect(loader).toHaveBeenCalledTimes(2);
    expect(callOrder).toEqual(['start:1', 'end:1', 'start:2', 'end:2']);
  });

  it('refuses to fetch NPC library rows for non-GMs even when the loader is called directly', async () => {
    useSessionStore.setState({ currentUser: { username: 'Player', characterId: null, isGm: false } });
    let load!: ReturnType<typeof useSession>['loadNpcTemplateData'];
    const Harness = () => { load = useSession().loadNpcTemplateData; return null; };
    renderToString(<Harness />);
    await load('session_001');
    expect(fromMock).not.toHaveBeenCalled();
  });
});
