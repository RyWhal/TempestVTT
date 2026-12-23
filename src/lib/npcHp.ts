export interface NPCHpState {
  hp: number;
  maxHp: number;
  notes: string;
}

export function parseNPCHp(notes?: string | null, fallbackHp = 30): NPCHpState {
  if (!notes) {
    return { hp: fallbackHp, maxHp: fallbackHp, notes: '' };
  }

  try {
    if (notes.startsWith('{') && notes.endsWith('}')) {
      const parsed = JSON.parse(notes);
      // Recognize only the HP envelope we write. Arbitrary JSON is still prose
      // from the user's perspective and must survive a subsequent HP edit.
      if (!parsed || Array.isArray(parsed) ||
          !Object.keys(parsed).every((key) => ['hp', 'maxHp', 'notes'].includes(key)) ||
          !(Number.isFinite(parsed.hp) || Number.isFinite(parsed.maxHp)) ||
          ('hp' in parsed && !Number.isFinite(parsed.hp)) ||
          ('maxHp' in parsed && !Number.isFinite(parsed.maxHp)) ||
          ('notes' in parsed && typeof parsed.notes !== 'string')) {
        return { hp: fallbackHp, maxHp: fallbackHp, notes };
      }
      const max = typeof parsed.maxHp === 'number' ? parsed.maxHp : (typeof parsed.hp === 'number' ? parsed.hp : fallbackHp);
      const cur = typeof parsed.hp === 'number' ? parsed.hp : max;
      return {
        hp: Math.max(0, cur),
        maxHp: Math.max(1, max),
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      };
    }
  } catch {
    // If not JSON, treat notes as raw string notes
  }

  return { hp: fallbackHp, maxHp: fallbackHp, notes };
}

export function formatNPCHp(hp: number, maxHp: number, notesStr: string = ''): string {
  return JSON.stringify({
    hp: Math.max(0, hp),
    maxHp: Math.max(1, maxHp),
    notes: notesStr,
  });
}

/** HP someone has actually set, or null for a token nobody tracks HP on. */
export function trackedHp(notes?: string | null): { hp: number; maxHp: number } | null {
  if (!notes?.startsWith('{')) return null;
  const parsed = parseNPCHp(notes);
  // Notes that are not our HP envelope come back whole.
  return parsed.notes === notes ? null : { hp: parsed.hp, maxHp: parsed.maxHp };
}

/** Read what was typed in an HP box: "12" sets it, "-7" and "+5" change it. */
export function readHpEntry(entry: string, current: number): number | null {
  const text = entry.trim();
  if (!/^[+-]?\d{1,6}$/.test(text)) return null;
  const number = Number(text);
  return Math.max(0, /^[+-]/.test(text) ? current + number : number);
}
