import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { DEFAULT_PATHS, prepareEvents, rankEvents } from './events.js';
import { buildStory } from './story.js';
import type {
  EvalCaptionSource,
  EvalChecks,
  EvalReport,
  EvalRow,
  EvalSummary,
  NormalizedEvent,
  StoryHighlightPage,
  StoryPack,
} from './types.js';

const STORY_PATH = 'out/story.json';
const REPORT_PATH = 'out/eval-captions.json';

/** Pull the scoreline out of a goal comment. */
function extractScoreline(comment: string): string | null {
  const match = comment.match(/Goal!\s+[^(]*?(\d+),\s+[^(]*?(\d+)/i);
  if (!match) return null;
  return `${match[1]}-${match[2]}`;
}

/** Take a player name and return the surname. */
function surname(name: string | null): string | null {
  if (!name) return null;
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1]?.replace(/\.$/, '');
  return last || null;
}

/** Check whether the caption text mentions the minute. */
function includesMinute(text: string, minute: number | null): boolean {
  if (minute === null) return true;
  const lower = text.toLowerCase();
  return (
    lower.includes(`${minute}'`) ||
    lower.includes(`${minute}'`) ||
    lower.includes(`minute ${minute}`) ||
    lower.includes(` ${minute} `) ||
    lower.startsWith(`${minute} `)
  );
}

/** Check whether the caption text mentions the player. */
function includesPlayer(text: string, player: string | null): boolean {
  const target = surname(player);
  if (!target) return true;
  return text.toLowerCase().includes(target.toLowerCase());
}

/** Check whether the caption text mentions the score. */
function includesScore(text: string, scoreline: string | null): boolean {
  if (!scoreline) return true;
  const [home, away] = scoreline.split('-');
  const lower = text.toLowerCase();
  return (
    lower.includes(scoreline) ||
    lower.includes(`${home}-${away}`) ||
    lower.includes(`${home} - ${away}`) ||
    (lower.includes(`${home},`) && lower.includes(` ${away}`))
  );
}

/** Check whether a caption includes the key facts for an event. */
function checkCaptionText(
  text: string,
  event: NormalizedEvent,
  pageMinute: number,
): EvalChecks {
  const scoreline = extractScoreline(event.comment);

  return {
    minute: includesMinute(text, event.minute) || pageMinute === event.minute,
    player: includesPlayer(text, event.player),
    score: includesScore(text, scoreline),
  };
}

/** Summarize the results for one caption source. */
function summarize(rows: EvalRow[], source: EvalCaptionSource): EvalSummary {
  const subset = rows.filter((row) => row.source === source);
  const passed = subset.filter((row) => row.passed).length;
  return {
    total: subset.length,
    passed,
    pass_rate: subset.length > 0 ? Number((passed / subset.length).toFixed(4)) : 1,
  };
}

/** Write the caption evaluation report to disk. */
function writeReport(path: string, report: EvalReport) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

/** Load the story pack, or build one if it does not exist yet. */
async function loadStoryPack(): Promise<StoryPack> {
  if (existsSync(STORY_PATH)) {
    return JSON.parse(readFileSync(STORY_PATH, 'utf8')) as StoryPack;
  }

  const prepared = prepareEvents({
    matchEventsPath: DEFAULT_PATHS.matchEvents,
    squadPaths: [...DEFAULT_PATHS.squads],
  });
  return buildStory(prepared);
}

/** Run the caption evaluation and write the report. */
async function main() {
  const prepared = prepareEvents({
    matchEventsPath: DEFAULT_PATHS.matchEvents,
    squadPaths: [...DEFAULT_PATHS.squads],
  });
  const story = await loadStoryPack();
  const rankedEvents = rankEvents(prepared.highlightEvents);
  const highlightPages = story.pages.filter(
    (page): page is StoryHighlightPage => page.type === 'highlight',
  );

  const count = Math.min(rankedEvents.length, highlightPages.length);
  const rows: EvalRow[] = [];

  for (let i = 0; i < count; i += 1) {
    const event = rankedEvents[i];
    const page = highlightPages[i];
    const expectedScore = extractScoreline(event.comment);
    const base = {
      index: i + 1,
      event_id: event.id,
      event_type: event.type,
      minute: event.minute,
      player: event.player,
      expected_score: expectedScore,
    };

    const feedText = `${page.headline} ${page.caption}`;
    const feedChecks = checkCaptionText(feedText, event, page.minute);
    rows.push({
      ...base,
      source: 'feed',
      caption: page.caption,
      checks: feedChecks,
      passed: feedChecks.minute && feedChecks.player && feedChecks.score,
    });

    if (page.ai_caption) {
      const aiText = `${page.headline} ${page.ai_caption}`;
      const aiChecks = checkCaptionText(aiText, event, page.minute);
      rows.push({
        ...base,
        source: 'ai',
        caption: page.ai_caption,
        checks: aiChecks,
        passed: aiChecks.minute && aiChecks.player && aiChecks.score,
      });
    }
  }

  const passed = rows.filter((row) => row.passed).length;
  const report: EvalReport = {
    total: rows.length,
    passed,
    pass_rate: rows.length > 0 ? Number((passed / rows.length).toFixed(4)) : 1,
    feed: summarize(rows, 'feed'),
    ai: summarize(rows, 'ai'),
    rows,
  };

  writeReport(REPORT_PATH, report);

  const feedFailed = report.feed.total - report.feed.passed;
  const aiFailed = report.ai.total - report.ai.passed;

  console.log(`Evaluated: ${report.total} caption checks (${report.feed.total} feed, ${report.ai.total} AI)`);
  console.log(`Feed passed: ${report.feed.passed}/${report.feed.total} (${(report.feed.pass_rate * 100).toFixed(0)}%)`);
  console.log(`AI passed: ${report.ai.passed}/${report.ai.total} (${(report.ai.pass_rate * 100).toFixed(0)}%)`);
  console.log(`Report: ${REPORT_PATH}`);

  if (feedFailed > 0 || aiFailed > 0) {
    console.error(`Caption eval failed: ${feedFailed} feed, ${aiFailed} AI`);
    process.exit(1);
  }
}

try {
  await main();
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
