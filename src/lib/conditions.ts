export interface ConditionPreset { name: string; glyph: string }

/** Conditions offered as one-tap chips. Any other text works as a custom one. */
export const CONDITION_PRESETS: ConditionPreset[] = [
  { name: 'Stunned', glyph: '💫' },
  { name: 'Prone', glyph: '🛌' },
  { name: 'Slowed', glyph: '🐌' },
  { name: 'Restrained', glyph: '⛓️' },
  { name: 'Immobilized', glyph: '🧊' },
  { name: 'Disoriented', glyph: '🌀' },
  { name: 'Exhausted', glyph: '🥵' },
  { name: 'Afflicted', glyph: '🤢' },
  { name: 'Surprised', glyph: '❗' },
  { name: 'Unconscious', glyph: '💤' },
  { name: 'Focused', glyph: '🎯' },
  { name: 'Determined', glyph: '🔥' },
  { name: 'Empowered', glyph: '⚡' },
  { name: 'Enhanced', glyph: '✨' },
];

export const MAX_CONDITIONS = 8;
export const MAX_CONDITION_LENGTH = 24;

const glyphs = new Map(CONDITION_PRESETS.map(({ name, glyph }) => [name.toLowerCase(), glyph]));

/** The badge drawn on the token: a preset's glyph, or a custom one's first letter. */
export const conditionGlyph = (condition: string): string =>
  glyphs.get(condition.toLowerCase()) ?? [...condition][0]?.toUpperCase() ?? '?';

/** Trim, drop blanks and repeats, and cap what other clients can send. */
export const cleanConditions = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const text = item.trim().slice(0, MAX_CONDITION_LENGTH);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    result.push(text);
    if (result.length === MAX_CONDITIONS) break;
  }
  return result;
};
