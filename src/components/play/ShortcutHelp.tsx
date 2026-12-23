import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
const MOD = isMac ? '⌘' : 'Ctrl';

interface Shortcut { keys: string[]; does: string; gmOnly?: boolean }

const GROUPS: Array<{ title: string; items: Shortcut[] }> = [
  {
    title: 'Tools',
    items: [
      { keys: ['V'], does: 'Select and move' },
      { keys: ['R'], does: 'Measure' },
      { keys: ['D'], does: 'Draw' },
      { keys: ['E'], does: 'Erase drawings' },
      { keys: ['F'], does: 'Fog of war', gmOnly: true },
      { keys: ['X'], does: 'Paint effects', gmOnly: true },
      { keys: ['P'], does: 'Ping' },
      { keys: ['Esc'], does: 'Cancel, or put the tool down' },
    ],
  },
  {
    title: 'Table',
    items: [
      { keys: [MOD, 'Z'], does: 'Undo your last map change' },
      { keys: ['Arrows'], does: 'Move the selected token' },
      { keys: ['Shift', 'Arrows'], does: 'Move it a little' },
      { keys: ['Shift', 'Click'], does: 'Select several tokens' },
      { keys: ['Alt', 'Click'], does: 'Ping without the tool' },
      { keys: ['Space', 'Drag'], does: 'Move the map while a tool is active' },
      { keys: ['+', '−', '0'], does: 'Zoom in, out, fit' },
    ],
  },
  {
    title: 'Panels',
    items: [
      { keys: ['I'], does: 'Initiative' },
      { keys: ['T'], does: 'Players and tokens' },
      { keys: ['M'], does: 'Maps', gmOnly: true },
      { keys: ['C'], does: 'Chat' },
      { keys: ['G'], does: 'Dice' },
      { keys: ['?'], does: 'This list' },
    ],
  },
];

export const ShortcutHelp: React.FC<{ isGM: boolean; onClose: () => void }> = ({ isGM, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(event) => event.stopPropagation()}
        className="max-h-full w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/15 bg-slate-950/95 p-5 text-slate-100 shadow-2xl animate-rise-in"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">Keyboard shortcuts</h2>
          <button ref={closeRef} onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          {GROUPS.map((group) => (
            <section key={group.title}>
              <h3 className="mb-2 text-xs font-semibold text-slate-400">{group.title}</h3>
              <ul className="space-y-1.5">
                {group.items.filter((item) => isGM || !item.gmOnly).map((item) => (
                  <li key={item.does} className="flex items-start justify-between gap-3 text-xs">
                    <span className="text-slate-300">{item.does}</span>
                    <span className="flex shrink-0 gap-1">
                      {item.keys.map((key) => (
                        <kbd key={key} className="rounded border border-slate-700 bg-slate-800 px-1.5 font-mono text-[10px] leading-4 text-slate-200">{key}</kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
