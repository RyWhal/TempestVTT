// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from '../../stores/chatStore';
import type { DiceRoll } from '../../types';

const { sessionState } = vi.hoisted(() => ({
  sessionState: { session: { id: 'table' }, currentUser: { username: 'Kaladin', isGm: false } },
}));
vi.mock('../../stores/sessionStore', () => ({ useSessionStore: (select: (s: typeof sessionState) => unknown) => select(sessionState) }));
vi.mock('../../hooks/usePlayerAccents', () => ({ usePlayerAccent: () => '#60a5fa' }));
import { RemoteRollPopups } from './RemoteRollPopups';

const makeRoll = (id: string, username = 'Shallan', value = 17, visibility: DiceRoll['visibility'] = 'public'): DiceRoll => ({
  id, sessionId: 'table', username, characterName: null, rollExpression: '1d20+3',
  rollResults: { dice: [{ type: 'd20', count: 1, results: [value] }], modifier: 3, total: value + 3 },
  visibility, plotDiceResults: null, createdAt: new Date().toISOString(),
});

beforeEach(() => {
  vi.useFakeTimers();
  useChatStore.getState().clearChatState();
  sessionState.currentUser = { username: 'Kaladin', isGm: false };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('other players\' roll popups', () => {
  it('shows the dice and total of another player\'s roll, then goes away by itself', () => {
    render(<RemoteRollPopups suppressed={false} onOpenDice={() => {}} />);
    act(() => { useChatStore.getState().announceRemoteRoll(makeRoll('a')); });
    const popup = screen.getByTestId('remote-roll-popup');
    expect(popup.textContent).toContain('Shallan');
    expect(popup.textContent).toContain('20');
    expect(screen.getByLabelText('d20 showing 17')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.queryByTestId('remote-roll-popup')).toBeNull();
    expect(useChatStore.getState().remoteRollFeed).toEqual([]);
  });

  it('stays out of the way while the dice log is open, and does not catch up afterwards', () => {
    const { rerender } = render(<RemoteRollPopups suppressed onOpenDice={() => {}} />);
    act(() => { useChatStore.getState().announceRemoteRoll(makeRoll('a')); });
    expect(screen.queryByTestId('remote-roll-popup')).toBeNull();
    rerender(<RemoteRollPopups suppressed={false} onOpenDice={() => {}} />);
    expect(screen.queryByTestId('remote-roll-popup')).toBeNull();
  });

  it('never shows the viewer their own roll or a roll they may not see', () => {
    render(<RemoteRollPopups suppressed={false} onOpenDice={() => {}} />);
    act(() => {
      useChatStore.getState().announceRemoteRoll(makeRoll('own', 'Kaladin'));
      useChatStore.getState().announceRemoteRoll(makeRoll('secret', 'Shallan', 12, 'gm_only'));
    });
    expect(screen.queryByTestId('remote-roll-popup')).toBeNull();
  });

  it('marks a natural 20 and opens the dice log when clicked', () => {
    const onOpenDice = vi.fn();
    render(<RemoteRollPopups suppressed={false} onOpenDice={onOpenDice} />);
    act(() => { useChatStore.getState().announceRemoteRoll(makeRoll('crit', 'Shallan', 20)); });
    const popup = screen.getByTestId('remote-roll-popup');
    expect(popup.getAttribute('data-roll-highlight')).toBe('crit');
    expect(popup.textContent).toContain('Nat 20');
    fireEvent.click(popup);
    expect(onOpenDice).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('remote-roll-popup')).toBeNull();
  });
});
