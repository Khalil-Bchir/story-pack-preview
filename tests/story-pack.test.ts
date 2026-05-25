import { describe, expect, it } from 'vitest';

import { DEFAULT_PATHS, prepareEvents } from '../src/events.js';
import { buildStory, validateStoryPack } from '../src/story.js';
import type { PreparedEvents } from '../src/types.js';

const minimalPack = {
  story_id: 'test-pack',
  title: 'Test Match',
  source: 'data/match_events.json',
  created_at: '2025-11-09T17:00:00Z',
  pages: [
    {
      type: 'cover',
      headline: 'Celtic vs Kilmarnock',
      image: '../assets/example.jpg',
    },
  ],
};

describe('story pack', () => {
  it('validates a minimal pack with cover at index 0', () => {
    expect(validateStoryPack(minimalPack)).toBe(true);
    expect(minimalPack.pages[0]?.type).toBe('cover');
  });

  it('rejects incomplete packs', () => {
    expect(validateStoryPack({ title: 'incomplete' })).toBe(false);
  });

  it('builds a valid pack with cover at index 0', async () => {
    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const pack = await buildStory(prepared);
    expect(validateStoryPack(pack)).toBe(true);
    expect(pack.pages[0]?.type).toBe('cover');
  });

  it('contains exactly one cover page and it is first', async () => {
    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const pack = await buildStory(prepared);
    const coverCount = pack.pages.filter((p) => p.type === 'cover').length;
    expect(coverCount).toBe(1);
    expect(pack.pages[0]?.type).toBe('cover');
  });

  it('adds no-highlights info page when there are no highlights', async () => {
    const emptyPrepared: PreparedEvents = {
      sourcePath: 'data/match_events.json',
      matchInfo: { description: 'Empty Match', contestant: [] },
      events: [],
      highlightEvents: [],
    };

    const pack = await buildStory(emptyPrepared);
    expect(pack.pages[0]?.type).toBe('cover');
    expect(pack.pages[1]?.type).toBe('info');
    expect(pack.pages[1]).toMatchObject({ headline: 'No highlights' });
  });

  it('keeps highlight pages unique in output', async () => {
    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const pack = await buildStory(prepared);
    const highlightPages = pack.pages.filter((p) => p.type === 'highlight');
    const identities = highlightPages.map(
      (p) => `${p.minute}|${p.headline}|${p.caption}`,
    );
    expect(new Set(identities).size).toBe(identities.length);
  });

  it('keeps highlight ordering deterministic for the same input', async () => {
    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const a = (await buildStory(prepared))
      .pages.filter((p) => p.type === 'highlight')
      .map((p) => `${p.minute}|${p.headline}|${p.caption}`);
    const b = (await buildStory(prepared))
      .pages.filter((p) => p.type === 'highlight')
      .map((p) => `${p.minute}|${p.headline}|${p.caption}`);

    expect(a).toEqual(b);
  });

  it('fills required metadata from prepared input', async () => {
    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const pack = await buildStory(prepared);
    expect(pack.story_id.length).toBeGreaterThan(0);
    expect(pack.source).toBe(DEFAULT_PATHS.matchEvents);
    expect(pack.created_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/,
    );
  });

  it('links pages to catalogued match photos from assets/', async () => {
    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const pack = await buildStory(prepared);
    const cover = pack.pages[0];
    expect(cover?.type).toBe('cover');
    if (cover?.type === 'cover') {
      expect(cover.image).toBe('../assets/21521989.jpg');
    }

    const highlights = pack.pages.filter((p) => p.type === 'highlight');
    expect(highlights.length).toBeGreaterThan(0);
    expect(
      highlights.every((p) =>
        p.image === undefined || /^\.\.\/assets\/215\d+\.jpg$/.test(p.image),
      ),
    ).toBe(true);

    const engels = highlights.find((p) => p.headline.includes('Engels'));
    expect(engels?.image).toBe('../assets/21522436.jpg');

    const kenny = highlights.find((p) => p.headline.includes('Kenny'));
    expect(kenny?.image).toMatch(/215220(57|58|71)\.jpg$/);

    const tierney = highlights.find((p) => p.headline.includes('Tierney'));
    expect(tierney?.image).toMatch(/215223(28|45)\.jpg$/);

    const tierneyCorner = highlights.find(
      (p) =>
        p.headline.includes('K. Tierney') &&
        p.caption.startsWith('Corner, Kilmarnock.'),
    );
    expect(tierneyCorner?.image).toBeUndefined();

    const maedaGoal = highlights.find(
      (p) => p.headline.includes('Maeda') && p.headline.includes('Goal'),
    );
    expect(maedaGoal?.image).toMatch(/2152241[234]\.jpg$/);

    const brown = highlights.find((p) => p.headline.includes('J. Brown'));
    expect(brown?.image).toBeUndefined();

    const yang = highlights.find((p) => p.headline.includes('Yang Hyun-Jun'));
    expect(yang?.image).toBeUndefined();

    const trusty = highlights.find((p) => p.headline.includes('A. Trusty'));
    expect(trusty?.image).toBeUndefined();
  });

  it('adds ranking explanation text to highlight pages', async () => {
    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const pack = await buildStory(prepared);
    const highlights = pack.pages.filter((p) => p.type === 'highlight');
    expect(highlights.length).toBeGreaterThan(0);
    expect(
      highlights.every((p) =>
        typeof p.explanation === 'string' &&
        /^[a-z_]+=\d+( \+ late_bonus=\d+)?$/.test(p.explanation),
      ),
    ).toBe(true);
  });

  it('omits ai_caption when OpenRouter API key is not set', async () => {
    const prevKey = process.env.OPENROUTER_API_KEY;
    const prevApi = process.env.API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.API_KEY;

    const prepared = prepareEvents({
      matchEventsPath: DEFAULT_PATHS.matchEvents,
      squadPaths: [...DEFAULT_PATHS.squads],
    });

    const pack = await buildStory(prepared);
    const highlights = pack.pages.filter((p) => p.type === 'highlight');
    expect(highlights.every((p) => p.ai_caption === undefined)).toBe(true);

    if (prevKey) process.env.OPENROUTER_API_KEY = prevKey;
    if (prevApi) process.env.API_KEY = prevApi;
  });
});
