import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PATHS,
  deduplicateHighlights,
  formatMinute,
  formatMinuteOrDash,
  hasMatchClock,
  prepareEvents,
  rankEvents,
} from '../src/events.js';
import { loadMatchFile, loadRankingFile } from '../src/load-data.js';
import type { NormalizedEvent } from '../src/types.js';

function event(overrides: Partial<NormalizedEvent>): NormalizedEvent {
  return {
    id: '1',
    type: 'goal',
    comment: 'Goal',
    minute: 10,
    period: 1,
    second: 0,
    teamId: null,
    team: null,
    opponentTeamId: null,
    opponentTeam: null,
    playerId: null,
    player: null,
    player2Id: null,
    player2: null,
    timestamp: null,
    ...overrides,
  };
}

describe('load-data', () => {
  it('throws when a file is missing', () => {
    expect(() => loadMatchFile('data/no-such-file.json')).toThrow(
      'File not found',
    );
  });

  it('throws on invalid JSON', () => {
    expect(() => loadMatchFile('/dev/null')).toThrow('Invalid JSON');
  });
});

describe('prepareEvents', () => {
  it('loads Celtic vs Kilmarnock with resolved names', () => {
    const { matchInfo, events, highlightEvents } = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    expect(matchInfo.description).toBe('Celtic vs Kilmarnock');
    expect(events.some((e) => e.type === 'start')).toBe(false);
    expect(events.some((e) => e.type === 'goal')).toBe(true);

    const goal = events.find((e) => e.type === 'goal');
    expect(goal?.team).toBe('Celtic');
    expect(goal?.player).not.toMatch(/^[a-z0-9]{26}$/);

    expect(highlightEvents.length).toBe(events.length);
  });

  it('is stable for the same input', () => {
    const opts = {
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    };
    const a = prepareEvents(opts).highlightEvents.map((e) => e.id);
    const b = prepareEvents(opts).highlightEvents.map((e) => e.id);
    expect(a).toEqual(b);
  });

  it('passes strict when all events have a match clock', () => {
    expect(() =>
      prepareEvents({
        matchEventsPath: DEFAULT_PATHS.matchEvents,
        squadPaths: [...DEFAULT_PATHS.squads],
        strict: true,
      }),
    ).not.toThrow();
  });
});

describe('match clock and captions', () => {
  it('accepts regulation, extra time, and shootout periods when minute is set', () => {
    expect(hasMatchClock(event({ minute: 45, period: 1 }))).toBe(true);
    expect(hasMatchClock(event({ minute: 105, period: 3 }))).toBe(true);
    expect(hasMatchClock(event({ minute: 2, period: 5 }))).toBe(true);
    expect(hasMatchClock(event({ minute: null, period: 1 }))).toBe(false);
    expect(hasMatchClock(event({ minute: 10, period: 14 }))).toBe(false);
  });

  it('formats minutes for captions', () => {
    expect(formatMinute(event({ minute: 85, period: 2 }))).toBe("85'");
    expect(formatMinute(event({ minute: null, period: 2 }))).toBeNull();
    expect(formatMinuteOrDash(event({ minute: null, period: 2 }))).toBe('—');
  });
});

describe('deduplicateHighlights', () => {
  it('keeps first event when a highlight is duplicated', () => {
    const first = event({
      id: 'first',
      type: 'goal',
      minute: 90,
      period: 2,
      second: 10,
      teamId: 'team-a',
      playerId: 'player-1',
      comment: 'Goal! Team A 1, Team B 0.',
    });

    const duplicateWithNewId = {
      ...first,
      id: 'duplicate',
      timestamp: '2026-05-24T18:00:00Z',
    };

    const differentMoment = {
      ...first,
      id: 'other',
      second: 11,
    };

    const result = deduplicateHighlights([
      first,
      duplicateWithNewId,
      differentMoment,
    ]);

    expect(result.map((e) => e.id)).toEqual(['first', 'other']);
  });
});

describe('rankEvents', () => {
  it('applies late-minute bonus and keeps deterministic order', () => {
    const earlyGoal = event({ id: 'goal-early', type: 'goal', minute: 10 });
    const lateGoal = event({ id: 'goal-late', type: 'goal', minute: 90 });
    const sameScoreLater = event({ id: 'shot-later', type: 'attempt saved', minute: 80 });
    const sameScoreEarlier = event({ id: 'shot-earlier', type: 'attempt saved', minute: 50 });
    const sameScoreSameMinuteB = event({ id: 'b-id', type: 'yellow card', minute: 30 });
    const sameScoreSameMinuteA = event({ id: 'a-id', type: 'yellow card', minute: 30 });

    const ranked = rankEvents([
      sameScoreSameMinuteB,
      sameScoreEarlier,
      earlyGoal,
      sameScoreLater,
      lateGoal,
      sameScoreSameMinuteA,
    ]);

    expect(ranked.map((e) => e.id)).toEqual([
      'goal-late',
      'goal-early',
      'shot-later',
      'shot-earlier',
      'a-id',
      'b-id',
    ]);
  });

  it('caps returned highlights using max_pages from weights.json', () => {
    const { max_pages } = loadRankingFile(DEFAULT_PATHS.rankingConfig);
    const ranked = rankEvents(
      Array.from({ length: 10 }, (_, i) =>
        event({ id: `goal-${i}`, type: 'goal', minute: 90 - i }),
      ),
    );

    expect(ranked).toHaveLength(max_pages);
  });
});
