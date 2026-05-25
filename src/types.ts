/** A single raw event exactly as it comes from the match events file. */
export interface RawMatchEvent {
  id: string;
  type: string;
  comment?: string;
  minute?: string | number;
  period?: string | number;
  second?: string | number;
  time?: string;
  timestamp?: string;
  lastModified?: string;
  teamRef1?: string;
  teamRef2?: string;
  playerRef1?: string;
  playerRef2?: string;
}

/** Basic match details shared with the rest of the pipeline. */
export interface MatchInfo {
  description: string;
  contestant: Array<{
    id: string;
    name: string;
    shortName: string;
    code: string;
  }>;
}

/** The full shape of the raw match events JSON file. */
export interface RawMatchEventsFile {
  matchInfo: MatchInfo;
  messages: Array<{
    language: string;
    message: RawMatchEvent[];
  }>;
}

/** The squad file used to turn player ids into display names. */
export interface SquadFile {
  squad: Array<{
    person: Array<{ id: string; matchName: string }>;
  }>;
}

/** A cleaned event shape used after loading, parsing, and lookup work is done. */
export interface NormalizedEvent {
  id: string;
  type: string;
  comment: string;
  minute: number | null;
  period: number | null;
  second: number | null;
  teamId: string | null;
  team: string | null;
  opponentTeamId: string | null;
  opponentTeam: string | null;
  playerId: string | null;
  player: string | null;
  player2Id: string | null;
  player2: string | null;
  timestamp: string | null;
}

/** The prepared match bundle that later steps use to build a story. */
export interface PreparedEvents {
  /** The input file path this prepared data came from. */
  sourcePath: string;
  matchInfo: MatchInfo;
  events: NormalizedEvent[];
  highlightEvents: NormalizedEvent[];
}

/** One image entry from the asset description file. */
export interface AssetDescription {
  filename: string;
  description: string;
}

/** The ranking settings used to score and limit highlight pages. */
export interface RankingConfig {
  event_weights: Record<string, number>;
  late_minute_bonus_after: number;
  late_minute_bonus: number;
  max_pages: number;
}

/** The opening page that introduces the story. */
export interface StoryCoverPage {
  type: 'cover';
  headline: string;
  subheadline?: string;
  image: string;
}

/** A highlight page for one key moment from the match. */
export interface StoryHighlightPage {
  type: 'highlight';
  minute: number;
  headline: string;
  caption: string;
  ai_caption?: string;
  image?: string;
  explanation?: string;
}

/** A simple text page, usually used for fallback or extra context. */
export interface StoryInfoPage {
  type: 'info';
  headline: string;
  body?: string;
}

/** Any page that can appear in the final story pack. */
export type StoryPage = StoryCoverPage | StoryHighlightPage | StoryInfoPage;

/** The final JSON document written out as a story pack. */
export interface StoryPack {
  story_id: string;
  title: string;
  source: string;
  created_at: string;
  metrics?: Record<string, unknown>;
  pages: StoryPage[];
}

/** Checks used to judge whether a caption captured the key facts. */
export interface EvalChecks {
  minute: boolean;
  player: boolean;
  score: boolean;
}

/** Where an evaluated caption came from. */
export type EvalCaptionSource = 'feed' | 'ai';

/** One row in the caption evaluation output. */
export interface EvalRow {
  index: number;
  event_id: string;
  event_type: string;
  minute: number | null;
  player: string | null;
  expected_score: string | null;
  source: EvalCaptionSource;
  caption: string;
  checks: EvalChecks;
  passed: boolean;
}

/** Summary numbers for one caption source in the eval report. */
export interface EvalSummary {
  total: number;
  passed: number;
  pass_rate: number;
}

/** The full evaluation report comparing feed captions and AI captions. */
export interface EvalReport {
  total: number;
  passed: number;
  pass_rate: number;
  feed: EvalSummary;
  ai: EvalSummary;
  rows: EvalRow[];
}
