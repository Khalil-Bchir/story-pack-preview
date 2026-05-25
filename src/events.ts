import {
  buildTeamLookup,
  extractEvents,
  loadMatchFile,
  loadRankingFile,
  loadSquadMaps,
  resolveName,
} from './load-data.js';
import type {
  NormalizedEvent,
  PreparedEvents,
  RankingConfig,
  RawMatchEvent,
} from './types.js';

// Event types we leave out when picking highlights.
// Goals and shots still stay in. See `DECISIONS.md` for the full reasoning.
const SKIP_TYPES = new Set([
  'start',
  'start delay',
  'end delay',
  'end 1',
  'end 2',
  'end 14',
  'added time',
  'lineup',
  'free kick won',
  'free kick lost',
]);

// Real match periods: first half, second half, extra time, and shootout.
const PLAYING_PERIODS = new Set([1, 2, 3, 4, 5]);

/** Default file paths used by the CLI. */
export const DEFAULT_PATHS = {
  matchEvents: 'data/match_events.json',
  squads: ['data/celtic-squad.json', 'data/kilmarnock-squad.json'],
  rankingConfig: 'weights.json',
} as const;

/** Turn a raw number value into a real number or `null`. */
function parseIntOrNull(value: string | number | undefined): number | null {
  if (value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

/** Turn one raw event into our cleaned event shape. */
function normalize(raw: RawMatchEvent): NormalizedEvent {
  return {
    id: raw.id,
    type: raw.type,
    comment: raw.comment ?? '',
    minute: parseIntOrNull(raw.minute),
    period: parseIntOrNull(raw.period),
    second: parseIntOrNull(raw.second),
    teamId: raw.teamRef1 ?? null,
    team: null,
    opponentTeamId: raw.teamRef2 ?? null,
    opponentTeam: null,
    playerId: raw.playerRef1 ?? null,
    player: null,
    player2Id: raw.playerRef2 ?? null,
    player2: null,
    timestamp: raw.timestamp ?? null,
  };
}

/** Fill team and player names onto an event. */
function resolveRefs(
  event: NormalizedEvent,
  teams: Map<string, string>,
  players: Map<string, string>,
): NormalizedEvent {
  return {
    ...event,
    team: resolveName(teams, event.teamId),
    opponentTeam: resolveName(teams, event.opponentTeamId),
    player: resolveName(players, event.playerId),
    player2: resolveName(players, event.player2Id),
  };
}

/** Check whether an event has a usable match clock. */
export function hasMatchClock(event: NormalizedEvent): boolean {
  return (
    event.minute !== null &&
    event.period !== null &&
    PLAYING_PERIODS.has(event.period)
  );
}

/** Used in strict mode when an event is missing its match clock. */
export class MissingMatchClockError extends Error {
  constructor(readonly events: Array<{ id: string; type: string }>) {
    const summary = events
      .slice(0, 5)
      .map((e) => `${e.type} (${e.id})`)
      .join(', ');
    const more = events.length > 5 ? ` and ${events.length - 5} more` : '';
    super(
      `Strict mode: ${events.length} event(s) lack match clock: ${summary}${more}`,
    );
    this.name = 'MissingMatchClockError';
  }
}

/** Format the event minute for display. */
export function formatMinute(event: NormalizedEvent): string | null {
  if (!hasMatchClock(event) || event.minute === null) return null;
  return `${event.minute}'`;
}

/** Format the minute, or show a dash when it is missing. */
export function formatMinuteOrDash(event: NormalizedEvent): string {
  return formatMinute(event) ?? '—';
}

/** Load, clean, and prepare events for story building. */
export function prepareEvents(options: {
  matchEventsPath: string;
  squadPaths: string[];
  strict?: boolean;
}): PreparedEvents {
  const file = loadMatchFile(options.matchEventsPath);
  const teams = buildTeamLookup(file.matchInfo);
  const { players } = loadSquadMaps(...options.squadPaths);

  const events = extractEvents(file)
    .filter((raw) => !SKIP_TYPES.has(raw.type))
    .map((raw) => normalize(raw))
    .map((event) => resolveRefs(event, teams, players));

  if (options.strict) {
    const bad = events
      .filter((e) => !hasMatchClock(e))
      .map((e) => ({ id: e.id, type: e.type }));
    if (bad.length > 0) throw new MissingMatchClockError(bad);
  }

  return {
    sourcePath: options.matchEventsPath,
    matchInfo: file.matchInfo,
    events,
    highlightEvents: deduplicateHighlights(events.filter(hasMatchClock)),
  };
}

/** Map a raw event type to a ranking bucket. */
function toWeightType(type: string): string {
  switch (type) {
    case 'goal':
    case 'penalty goal':
      return 'goal';
    case 'penalty lost':
      return 'penalty_missed';
    case 'attempt saved':
      return 'shot_on_target';
    case 'attempt blocked':
    case 'miss':
    case 'post':
    case 'penalty won':
    case 'corner':
      return 'chance';
    case 'yellow card':
      return 'card_yellow';
    case 'red card':
      return 'card_red';
    case 'substitution':
      return 'substitution';
    default:
      return type;
  }
}

/** Load and validate the highlight ranking rules. */
function loadRankingConfig(): RankingConfig {
  const path = DEFAULT_PATHS.rankingConfig;
  const parsed = loadRankingFile(path) as Partial<RankingConfig>;

  if (!parsed.event_weights || typeof parsed.event_weights !== 'object') {
    throw new Error(`Invalid ranking config in ${path}: event_weights missing.`);
  }

  if (typeof parsed.late_minute_bonus_after !== 'number') {
    throw new Error(
      `Invalid ranking config in ${path}: late_minute_bonus_after must be a number.`,
    );
  }

  if (typeof parsed.late_minute_bonus !== 'number') {
    throw new Error(
      `Invalid ranking config in ${path}: late_minute_bonus must be a number.`,
    );
  }

  if (typeof parsed.max_pages !== 'number') {
    throw new Error(
      `Invalid ranking config in ${path}: max_pages must be a number.`,
    );
  }

  return {
    event_weights: parsed.event_weights as Record<string, number>,
    late_minute_bonus_after: parsed.late_minute_bonus_after,
    late_minute_bonus: parsed.late_minute_bonus,
    max_pages: parsed.max_pages,
  };
}

type ScoreBreakdown = {
  bucket: string;
  base: number;
  lateBonus: number;
};

/** Work out the score parts for one event. */
function getScoreBreakdown(
  event: NormalizedEvent,
  config: RankingConfig,
): ScoreBreakdown {
  const weightType = toWeightType(event.type);
  const base = config.event_weights[weightType] ?? 0;
  const lateBonus =
    event.minute !== null && event.minute > config.late_minute_bonus_after
      ? config.late_minute_bonus
      : 0;

  return { bucket: weightType, base, lateBonus };
}

/** Score one event for ranking. */
function scoreEvent(event: NormalizedEvent, config: RankingConfig): number {
  const breakdown = getScoreBreakdown(event, config);
  return breakdown.base + breakdown.lateBonus;
}

/** Explain how an event got its ranking score. */
export function explainEventRanking(event: NormalizedEvent): string {
  const breakdown = getScoreBreakdown(event, loadRankingConfig());
  if (breakdown.lateBonus > 0) {
    return `${breakdown.bucket}=${breakdown.base} + late_bonus=${breakdown.lateBonus}`;
  }
  return `${breakdown.bucket}=${breakdown.base}`;
}

/** Rank highlights and keep only the top results. */
export function rankEvents(events: NormalizedEvent[]): NormalizedEvent[] {
  const config = loadRankingConfig();
  return [...events]
    .sort((a, b) => {
      const scoreDiff = scoreEvent(b, config) - scoreEvent(a, config);
      if (scoreDiff !== 0) return scoreDiff;

      const minuteA = a.minute ?? -1;
      const minuteB = b.minute ?? -1;
      const minuteDiff = minuteB - minuteA;
      if (minuteDiff !== 0) return minuteDiff;

      return a.id.localeCompare(b.id);
    })
    .slice(0, config.max_pages);
}

/** Build a stable key for spotting duplicate highlights. */
function toHighlightIdentity(event: NormalizedEvent): string {
  return [
    event.type,
    event.minute,
    event.period,
    event.second,
    event.teamId,
    event.opponentTeamId,
    event.playerId,
    event.player2Id,
    event.comment,
  ].join('|');
}

/** Keep only the first copy of each highlight. */
export function deduplicateHighlights(
  events: NormalizedEvent[],
): NormalizedEvent[] {
  const seen = new Set<string>();
  const deduped: NormalizedEvent[] = [];

  for (const event of events) {
    const key = toHighlightIdentity(event);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(event);
  }

  return deduped;
}
