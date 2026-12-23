import { create } from 'zustand';
import type { InitiativeEntry, InitiativeRollLog } from '../types';
import type { Turn } from '../lib/turnOrder';

interface InitiativeState {
  entries: InitiativeEntry[];
  rollLogs: InitiativeRollLog[];
  /** Null when no fight is being tracked. */
  turn: Turn | null;
  setTurn: (turn: Turn | null) => void;
  setEntries: (entries: InitiativeEntry[]) => void;
  upsertEntry: (entry: InitiativeEntry) => void;
  removeEntry: (id: string) => void;
  setRollLogs: (logs: InitiativeRollLog[]) => void;
  addRollLog: (log: InitiativeRollLog) => void;
  renameSource: (
    sourceType: InitiativeEntry['sourceType'],
    sourceId: string,
    sourceName: string
  ) => void;
  clearInitiativeState: () => void;
}

const sortEntries = (entries: InitiativeEntry[]) =>
  [...entries].sort((a, b) => {
    if (a.phase !== b.phase) return a.phase === 'fast' ? -1 : 1;
    const aTotal = a.total ?? -999;
    const bTotal = b.total ?? -999;
    if (aTotal !== bTotal) return bTotal - aTotal;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });

const sortLogs = (logs: InitiativeRollLog[]) =>
  [...logs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

export const useInitiativeStore = create<InitiativeState>()((set) => ({
  entries: [],
  rollLogs: [],
  turn: null,
  setTurn: (turn) => set({ turn }),
  setEntries: (entries) => set({ entries: sortEntries(entries) }),
  upsertEntry: (entry) =>
    set((state) => ({
      entries: sortEntries([
        ...state.entries.filter((existing) => existing.id !== entry.id),
        entry,
      ]),
    })),
  removeEntry: (id) =>
    set((state) => ({ entries: state.entries.filter((entry) => entry.id !== id) })),
  setRollLogs: (rollLogs) => set({ rollLogs: sortLogs(rollLogs).slice(0, 200) }),
  addRollLog: (log) =>
    set((state) => ({ rollLogs: sortLogs([log, ...state.rollLogs]).slice(0, 200) })),
  renameSource: (sourceType, sourceId, sourceName) =>
    set((state) => ({
      entries: sortEntries(
        state.entries.map((entry) =>
          entry.sourceType === sourceType && entry.sourceId === sourceId
            ? { ...entry, sourceName }
            : entry
        )
      ),
      rollLogs: sortLogs(
        state.rollLogs.map((log) =>
          log.sourceType === sourceType && log.sourceId === sourceId
            ? { ...log, sourceName }
            : log
        )
      ).slice(0, 200),
    })),
  clearInitiativeState: () => set({ entries: [], rollLogs: [], turn: null }),
}));
