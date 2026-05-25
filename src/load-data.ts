/**
 * Read match + squad JSON from disk and build ID → name maps.
 * Normalizing and filtering events happens in events.ts.
 */
import { readFileSync } from 'node:fs';

import type {
  AssetDescription,
  MatchInfo,
  RankingConfig,
  RawMatchEvent,
  RawMatchEventsFile,
  SquadFile,
} from './types.js';

export const DEFAULT_ASSET_CATALOG_PATH = 'assets/asset_descriptions.json';

/** Read a JSON file and give a clear error if something goes wrong. */
export function readJsonFile(path: string): unknown {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as NodeJS.ErrnoException).code
        : undefined;
    if (code === 'ENOENT') {
      throw new Error(`File not found: ${path}`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${path}: ${detail}`);
  }

  try {
    return JSON.parse(raw);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid JSON in ${path}: ${error.message}`);
    }
    throw error;
  }
}

/** Load the match events file. */
export function loadMatchFile(path: string): RawMatchEventsFile {
  return readJsonFile(path) as RawMatchEventsFile;
}

/** Load the rules used to score highlights. */
export function loadRankingFile(path: string): RankingConfig {
  return readJsonFile(path) as RankingConfig;
}

/** Load the image catalog. */
export function loadAssetCatalog(
  path = DEFAULT_ASSET_CATALOG_PATH,
): AssetDescription[] {
  const data = readJsonFile(path) as { assets?: AssetDescription[] };
  return data.assets ?? [];
}

/** Load squad files and map player ids to names. */
export function loadSquadMaps(...paths: string[]) {
  const players = new Map<string, string>();

  for (const path of paths) {
    const squadFile = readJsonFile(path) as SquadFile;
    for (const entry of squadFile.squad) {
      for (const person of entry.person) {
        players.set(person.id, person.matchName);
      }
    }
  }

  return { players };
}

/** Map each team id to its short name. */
export function buildTeamLookup(matchInfo: MatchInfo): Map<string, string> {
  const byId = new Map<string, string>();
  for (const team of matchInfo.contestant) {
    byId.set(team.id, team.shortName);
  }
  return byId;
}

/** Get the event list, using English when it is available. */
export function extractEvents(file: RawMatchEventsFile): RawMatchEvent[] {
  const english = file.messages.find((m) => m.language === 'en-gb');
  return english?.message ?? file.messages[0]?.message ?? [];
}

/** Turn an id into a name when we can. */
export function resolveName(
  lookup: Map<string, string>,
  id: string | null,
): string | null {
  if (!id) return null;
  return lookup.get(id) ?? id;
}
