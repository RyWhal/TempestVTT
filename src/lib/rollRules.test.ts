import { describe, expect, it } from 'vitest';
import { canSeeRoll, visibleRollsFilter } from './rollVisibility';
import { parseRollCommand } from './rollCommand';
import { linkify } from './linkify';

const gm = { username: 'Dalinar', isGm: true };
const player = { username: 'Kaladin', isGm: false };

describe('who may see a roll', () => {
  it('keeps the GM\'s secret rolls from players', () => {
    expect(canSeeRoll({ visibility: 'gm_only', username: 'Dalinar' }, player)).toBe(false);
    expect(canSeeRoll({ visibility: 'gm_only', username: 'Dalinar' }, gm)).toBe(true);
  });
  it('shows a player their own GM-only roll', () => {
    expect(canSeeRoll({ visibility: 'gm_only', username: 'Kaladin' }, player)).toBe(true);
  });
  it('keeps a self roll from everyone else, the GM included', () => {
    expect(canSeeRoll({ visibility: 'self', username: 'Kaladin' }, player)).toBe(true);
    expect(canSeeRoll({ visibility: 'self', username: 'Kaladin' }, gm)).toBe(false);
  });
  it('shows someone without a seat only public rolls', () => {
    expect(canSeeRoll({ visibility: 'public', username: 'Kaladin' }, null)).toBe(true);
    expect(canSeeRoll({ visibility: 'gm_only', username: 'Kaladin' }, null)).toBe(false);
  });
  it('asks the database for the same rolls, with the name quoted', () => {
    expect(visibleRollsFilter(player)).toBe('visibility.eq.public,username.eq."Kaladin"');
    expect(visibleRollsFilter(gm)).toContain('visibility.eq.gm_only');
    expect(visibleRollsFilter({ username: 'a",x.eq."b\\', isGm: false }))
      .toBe('visibility.eq.public,username.eq."a\\",x.eq.\\"b\\\\"');
  });
});

describe('/roll in chat', () => {
  it('leaves ordinary messages alone', () => {
    expect(parseRollCommand('I roll my eyes')).toBeNull();
    expect(parseRollCommand('/rally the troops')).toBeNull();
  });
  it('reads dice, modifiers and advantage', () => {
    expect(parseRollCommand('/roll 2d6+3')).toEqual({ expression: '2d6+3', mode: 'normal' });
    expect(parseRollCommand('/r d20 + 5 adv')).toEqual({ expression: '1d20+5', mode: 'advantage' });
    expect(parseRollCommand('/r 1d8+d6-1')).toEqual({ expression: '1d8+1d6-1', mode: 'normal' });
  });
  it.each(['/roll', '/roll 5', '/roll 2d7', '/roll 0d6', '/roll 2d20kh1'])('explains %s', (text) => {
    expect(parseRollCommand(text)).toHaveProperty('error');
  });
});

describe('links in chat', () => {
  it('links web addresses without the punctuation after them', () => {
    expect(linkify('See https://example.com/a?b=1. Then go')).toEqual([
      { text: 'See ' }, { text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' }, { text: '. Then go' },
    ]);
  });
  it('never links anything but http and https', () => {
    expect(linkify('javascript:alert(1) data:text/html,x')).toEqual([{ text: 'javascript:alert(1) data:text/html,x' }]);
  });
});
