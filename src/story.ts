import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Ajv, type ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';

import { explainEventRanking, rankEvents } from './events.js';
import { captionDelayMs, generateAiCaption, openRouterApiKey, openRouterModel, shouldStopAiCaptions, sleep } from './ai-captions.js';
import { loadAssetCatalog } from './load-data.js';
import type {
  AssetDescription,
  NormalizedEvent,
  PreparedEvents,
  StoryCoverPage,
  StoryHighlightPage,
  StoryInfoPage,
  StoryPack,
} from './types.js';

const schemaPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../schema/story.schema.json',
);

/**
 * Load the story schema once and turn it into a validator.
 */
function loadValidator() {
  let schema: Record<string, unknown>;
  try {
    schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid JSON in story schema: ${schemaPath}`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to load story schema: ${detail}`);
  }

  delete schema.$schema;

  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats.default(ajv);
  return ajv.compile(schema);
}

const validatePack = loadValidator();

/** Turn an asset filename into the relative path used in story pages. */
function assetPath(filename: string): string {
  return `../assets/${filename}`;
}

/** Take a player name and return the last part as the surname. */
function playerSurname(player: string | null): string | null {
  if (!player) return null;
  const parts = player.trim().split(/\s+/);
  const last = parts[parts.length - 1]?.replace(/\.$/, '');
  return last || null;
}

/** Check whether an asset description looks like it belongs to a team. */
function assetMatchesTeam(asset: AssetDescription, team: string | null): boolean {
  if (!team) return false;
  return asset.description.toLowerCase().includes(`${team.toLowerCase()}'s`);
}

/** Figure out which team a highlight is about from the event text. */
function highlightTeam(event: NormalizedEvent): string | null {
  const goalMatch = event.comment.match(
    /^Goal!\s+(.+?)\s+\d+,\s+.+?\s+\d+\./i,
  );
  if (goalMatch?.[1]) return goalMatch[1];

  const directTeamMatch = event.comment.match(
    /^(?:Penalty|Corner|Substitution),?\s+([^.]+)\./i,
  );
  if (directTeamMatch?.[1]) return directTeamMatch[1];

  const playerTeamMatch = event.comment.match(/\(([^)]+)\)/);
  if (playerTeamMatch?.[1]) return playerTeamMatch[1];

  return event.team;
}

/** Pull the score out of a goal comment like "Goal! Celtic 4, Kilmarnock 0". */
function scoreAfterGoal(comment: string): string | null {
  const match = comment.match(/Goal! Celtic (\d+), Kilmarnock (\d+)/i);
  if (!match) return null;
  return `${match[1]}-${match[2]}`;
}

/** Return the first unused asset filename from a list and mark it as used. */
function firstUnusedFilename(
  entries: AssetDescription[],
  used: Set<string>,
): string | null {
  for (const entry of entries) {
    if (!used.has(entry.filename)) {
      used.add(entry.filename);
      return entry.filename;
    }
  }
  if (entries[0]) {
    used.add(entries[0].filename);
    return entries[0].filename;
  }
  return null;
}

/** Pick a cover image, usually the teams walking out before the match. */
function pickCoverImage(assets: AssetDescription[]): string {
  const walkout = assets.find((asset) =>
    /walks out onto the pitch/i.test(asset.description),
  );
  return assetPath((walkout ?? assets[0]!).filename);
}

/**
 * Pick the best photo for a highlight using the team, player, and event details.
 */
function pickHighlightImage(
  event: NormalizedEvent,
  assets: AssetDescription[],
  used: Set<string>,
): string | undefined {
  const teamAssets = assets.filter((asset) =>
    assetMatchesTeam(asset, highlightTeam(event)),
  );
  if (teamAssets.length === 0) return undefined;

  const surname = playerSurname(event.player);
  const candidates = surname
    ? teamAssets.filter((asset) =>
        asset.description.toLowerCase().includes(surname.toLowerCase()),
      )
    : [];

  if (candidates.length > 0) {
    if (event.type === 'penalty goal') {
      const penalty = candidates.filter((asset) =>
        /scores a penalty/i.test(asset.description),
      );
      const filename = firstUnusedFilename(penalty, used);
      if (filename) return assetPath(filename);
    }

    if (event.type === 'goal' || event.type === 'penalty goal') {
      const score = scoreAfterGoal(event.comment);
      if (score) {
        const byScore = candidates.filter((asset) =>
          asset.description.includes(`make it ${score}`),
        );
        const goalMoments = byScore.filter((asset) =>
          /celebrates scoring|scores to make it|scores a penalty/i.test(
            asset.description,
          ),
        );
        const filename = firstUnusedFilename(
          goalMoments.length > 0 ? goalMoments : byScore,
          used,
        );
        if (filename) return assetPath(filename);
      }

      const goalish = candidates.filter((asset) =>
        /celebrates scoring|scores to make it|scores a penalty/i.test(
          asset.description,
        ),
      );
      const filename = firstUnusedFilename(goalish, used);
      if (filename) return assetPath(filename);
    }

    const inAction = candidates.filter((asset) =>
      /in action/i.test(asset.description),
    );
    const actionFilename = firstUnusedFilename(inAction, used);
    if (actionFilename) return assetPath(actionFilename);

    const playerFilename = firstUnusedFilename(candidates, used);
    if (playerFilename) return assetPath(playerFilename);
  }

  return undefined;
}

/** Check whether a story pack matches the schema. */
export function validateStoryPack(data: unknown): boolean {
  return validatePack(data) === true;
}

/** Return simple validation errors when a story pack is invalid. */
export function getStoryPackValidationErrors(data: unknown): string[] | null {
  if (validatePack(data)) return null;
  return (validatePack.errors ?? []).map(
    (e: ErrorObject) => `${e.instancePath || '/'} ${e.message ?? 'invalid'}`,
  );
}

/** Turn words like "penalty goal" into title case. */
function toTitleCaseWords(text: string): string {
  return text
    .split(' ')
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

/** Build a readable story id from the match title and timestamp. */
function makeStoryId(matchTitle: string, createdAt: string): string {
  const slug = matchTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const stamp = createdAt.replace(/[-:.TZ]/g, '').slice(0, 14);
  return `${slug || 'match'}-${stamp}`;
}

/** Build the opening cover page for the story. */
function buildCoverPage(
  matchTitle: string,
  assets: AssetDescription[],
): StoryCoverPage {
  return {
    type: 'cover',
    headline: matchTitle,
    subheadline: 'Match highlights',
    image: pickCoverImage(assets),
  };
}

/** Build one highlight page from a ranked event. */
function toHighlightPage(
  event: NormalizedEvent,
  assets: AssetDescription[],
  usedImages: Set<string>,
): StoryHighlightPage | null {
  if (event.minute === null) return null;
  const typeLabel = toTitleCaseWords(event.type);
  const actor = event.player ? ` - ${event.player}` : '';
  const image = pickHighlightImage(event, assets, usedImages);

  return {
    type: 'highlight',
    minute: event.minute,
    headline: `${typeLabel}${actor}`,
    caption: event.comment || `${typeLabel} at ${event.minute}'`,
    ...(image ? { image } : {}),
    explanation: explainEventRanking(event),
  };
}

/** Build the fallback page used when there are no highlights. */
function buildNoHighlightsPage(): StoryInfoPage {
  return {
    type: 'info',
    headline: 'No highlights',
    body: 'No highlight-worthy events were found for this match.',
  };
}

/** Build the closing page shown after the highlights. */
function buildFullTimePage(matchTitle: string): StoryInfoPage {
  return {
    type: 'info',
    headline: 'Full-time',
    body: `End of highlights for ${matchTitle}.`,
  };
}

/** Build the full story pack from prepared events and available assets. */
export async function buildStory(prepared: PreparedEvents): Promise<StoryPack> {
  const assets = loadAssetCatalog();
  const usedImages = new Set<string>();
  const createdAt = new Date().toISOString();
  const cover = buildCoverPage(prepared.matchInfo.description, assets);
  const rankedEvents = rankEvents(prepared.highlightEvents);
  const highlightPages = rankedEvents
    .map((event) => toHighlightPage(event, assets, usedImages))
    .filter((page): page is StoryHighlightPage => page !== null);

  const apiKey = openRouterApiKey();
  if (apiKey && highlightPages.length > 0) {
    const delayMs = captionDelayMs();
    console.log(`AI captions via OpenRouter: model=${openRouterModel()}, delay=${delayMs}ms`);
    let aiCaptionCount = 0;
    let stopAiCaptions = false;

    for (let i = 0; i < highlightPages.length; i += 1) {
      if (stopAiCaptions) break;

      const event = rankedEvents[i];
      const page = highlightPages[i];
      if (!event || !page) continue;

      console.log(`Generating AI caption ${i + 1}/${highlightPages.length}...`);
      try {
        page.ai_caption = await generateAiCaption(event);
        aiCaptionCount += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`Warning: AI caption skipped for highlight ${i + 1}: ${message.split('\n')[0]}`);
        if (shouldStopAiCaptions(message)) {
          stopAiCaptions = true;
          console.warn('Stopping AI captions — quota exhausted or invalid model');
        }
      }

      if (i < highlightPages.length - 1 && delayMs > 0 && !stopAiCaptions) {
        await sleep(delayMs);
      }
    }

    if (aiCaptionCount === 0) {
      console.warn('Warning: no ai_caption fields were added');
    } else if (aiCaptionCount < highlightPages.length) {
      console.warn(`Warning: ai_caption added for ${aiCaptionCount}/${highlightPages.length} highlights`);
    }
  } else if (!apiKey && highlightPages.length > 0) {
    console.warn('Warning: OPENROUTER_API_KEY not set — ai_caption omitted');
  }

  const pages: StoryPack['pages'] = [cover];
  if (highlightPages.length === 0) {
    pages.push(buildNoHighlightsPage());
  } else {
    pages.push(...highlightPages, buildFullTimePage(prepared.matchInfo.description));
  }

  const storyId = makeStoryId(prepared.matchInfo.description, createdAt);
  const pack: StoryPack = {
    story_id: storyId,
    title: prepared.matchInfo.description,
    source: prepared.sourcePath,
    created_at: createdAt,
    metrics: {
      event_count: prepared.events.length,
      highlight_input_count: prepared.highlightEvents.length,
      highlight_page_count: highlightPages.length,
    },
    pages,
  };

  const errors = getStoryPackValidationErrors(pack);
  if (errors) {
    throw new Error(`Generated story pack is invalid: ${errors.join('; ')}`);
  }

  return pack;
}
