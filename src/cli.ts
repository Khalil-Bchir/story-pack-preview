import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { openRouterApiKey } from './ai-captions.js';
import { DEFAULT_PATHS, formatMinuteOrDash, prepareEvents } from './events.js';
import { buildStory } from './story.js';

/** Get the value that comes after a CLI flag. */
function readArgValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  return value && !value.startsWith('--') ? value : undefined;
}

/** Read the CLI flags into one simple options object. */
function parseArgs(args: string[]) {
  const strict = args.includes('--strict');
  const buildStoryMode = args.includes('--build-story');
  const benchmarkMode = args.includes('--benchmark');
  const outputPath = readArgValue(args, '--out') ?? 'out/story.json';
  const weightsPath = readArgValue(args, '--weights');
  return { strict, buildStoryMode, benchmarkMode, outputPath, weightsPath };
}

/** Run the prepare step and print a short summary. */
function runPrepareCommand(strict: boolean) {
  const { matchInfo, events, highlightEvents } = prepareEvents({
    matchEventsPath: DEFAULT_PATHS.matchEvents,
    squadPaths: [...DEFAULT_PATHS.squads],
    strict,
  });

  const sample = highlightEvents[0];
  console.log(`Match: ${matchInfo.description}`);
  console.log(`Included events: ${events.length}`);
  console.log(`Highlight-eligible: ${highlightEvents.length}`);
  if (sample) {
    console.log(
      `Sample: ${formatMinuteOrDash(sample)} — ${sample.type} (${sample.player ?? 'no player'})`,
    );
  }
}

/** Write the story JSON and create the folder if needed. */
function writeStoryFile(outputPath: string, story: unknown) {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(story, null, 2)}\n`, 'utf8');
}

/** Time the prepare and story build steps. */
async function runBenchmarkCommand(strict: boolean) {
  const opts = {
    matchEventsPath: DEFAULT_PATHS.matchEvents,
    squadPaths: [...DEFAULT_PATHS.squads],
    strict,
  };

  const prepareStart = performance.now();
  const prepared = prepareEvents(opts);
  const prepareMs = performance.now() - prepareStart;

  const buildStart = performance.now();
  const story = await buildStory(prepared);
  const buildMs = performance.now() - buildStart;

  const highlights = story.pages.filter((p) => p.type === 'highlight').length;
  const aiCaptions = story.pages.filter(
    (p) => p.type === 'highlight' && p.ai_caption,
  ).length;

  console.log('Benchmark (1 run):');
  console.log(`  prepareEvents: ${prepareMs.toFixed(0)} ms`);
  console.log(`  buildStory:    ${buildMs.toFixed(0)} ms`);
  console.log(`  total:         ${(prepareMs + buildMs).toFixed(0)} ms`);
  console.log(
    `  pages: ${story.pages.length} (${highlights} highlights, ${aiCaptions} with ai_caption)`,
  );
  if (openRouterApiKey()) {
    console.log('  note: buildStory includes OpenRouter AI captions when a key is set');
  }
}

/** Build the story and save it to disk. */
async function runBuildStoryCommand(strict: boolean, outputPath: string) {
  const prepared = prepareEvents({
    matchEventsPath: DEFAULT_PATHS.matchEvents,
    squadPaths: [...DEFAULT_PATHS.squads],
    strict,
  });
  const story = await buildStory(prepared);
  writeStoryFile(outputPath, story);

  console.log(`Built story: ${outputPath}`);
  console.log(`Story id: ${story.story_id}`);
  console.log(`Pages: ${story.pages.length}`);
}

/** Run the CLI in the selected mode. */
async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.weightsPath) {
    process.env.STORY_WEIGHTS_PATH = args.weightsPath;
  }

  if (args.benchmarkMode) {
    await runBenchmarkCommand(args.strict);
    return;
  }

  if (args.buildStoryMode) {
    await runBuildStoryCommand(args.strict, args.outputPath);
    return;
  }

  runPrepareCommand(args.strict);
}

try {
  await main();
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
