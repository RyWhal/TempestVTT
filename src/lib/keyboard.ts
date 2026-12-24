/** True when the key press belongs to a field, a menu or a dialog, not the table. */
export const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(target.type);
  }
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
};

export const hasModifier = (event: KeyboardEvent) => event.metaKey || event.ctrlKey || event.altKey;
