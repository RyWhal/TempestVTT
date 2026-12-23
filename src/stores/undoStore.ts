import { create } from 'zustand';
import type { SaveResult } from '../lib/writeQueue';

export interface UndoEntry {
  /** What is undone, as it reads after "Undo": "move", "fog stroke". */
  label: string;
  run: () => Promise<SaveResult>;
}

const MAX_ENTRIES = 40;

interface UndoState {
  entries: UndoEntry[];
  push: (entry: UndoEntry) => void;
  /** Take back the newest change. Resolves to null when there is none. */
  undo: () => Promise<(SaveResult & { label: string }) | null>;
  clear: () => void;
}

/** This player's own recent changes to the map, newest last. */
export const useUndoStore = create<UndoState>()((set, get) => ({
  entries: [],
  push: (entry) => set((state) => ({ entries: [...state.entries, entry].slice(-MAX_ENTRIES) })),
  undo: async () => {
    const entry = get().entries[get().entries.length - 1];
    if (!entry) return null;
    set((state) => ({ entries: state.entries.filter((item) => item !== entry) }));
    const result = await entry.run();
    return { ...result, label: entry.label };
  },
  clear: () => set({ entries: [] }),
}));
