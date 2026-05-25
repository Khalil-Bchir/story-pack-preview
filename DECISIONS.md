# DECISIONS

## Heuristic and ranking
- Ranking is configured from root `weights.json` (copied from `weights.example.json` and loaded by `rankEvents()` in `src/events.ts`).
- Feed event types are mapped to coarse scoring buckets (e.g. `penalty goal` → `goal`, `attempt saved` → `shot_on_target`, `miss/post/attempt blocked` → `chance`).
- Final score = `event_weights[bucket]` + `late_minute_bonus` when `minute > late_minute_bonus_after`.
- Ranked output is deterministic: sort by **score desc**, then **minute desc**, then **id asc**.
- `rankEvents()` applies `max_pages` from `weights.json` as the returned highlight cap.

## Data handling (duplicates, missing fields, out‑of‑order minutes)

### Raw input shape
- `match_events.json` wraps events under `messages[].message[]`, not as a flat array.
- Timing fields (`minute`, `period`, `second`) arrive as strings and are cast to integers during normalization; missing or invalid values become `null` (never silently `0`).
- `teamRef1` / `teamRef2` and `playerRef1` / `playerRef2` are opaque IDs, not display names.
- Some administrative events (e.g. `lineup`) omit timing fields; normalization stores `null`, not a fake kickoff time.

### Match clock and highlights
- **Missing clock → not ranked as a timed highlight.** Only events with `minute !== null` and `period` in `{1, 2, 3, 4, 5}` (halves, extra time, shootout) enter `highlightEvents`. Period `14` and other feed metadata are excluded.
- **Duplicate highlight rows:** `deduplicateHighlights()` keeps the first occurrence and drops later copies based on an identity key (`type`, clock fields, refs, and comment). Event `id` is ignored so mirrored feed rows collapse to one highlight.
- Captions use `formatMinute()` (`"85'"`) or omit the minute; `formatMinuteOrDash()` shows `—` when unknown. `"0'"` appears only when the feed literally sent minute `0`.
- **`--strict`:** `prepareEvents({ strict: true })` throws if any included event lacks match clock (run via `pnpm prepare:strict`).

### Event type filter (applied before normalization)
Excluded types never enter the pipeline:
- Match lifecycle: `start`, `start delay`, `end delay`, `end 1`, `end 2`, `end 14`, `added time`, `lineup`
- Paired foul bookkeeping: `free kick won`, `free kick lost` (high volume, low highlight value)

Included types (action on the pitch):
- Scoring: `goal`, `penalty goal`
- Attempts: `miss`, `post`, `attempt saved`, `attempt blocked`
- Set pieces & discipline: `corner`, `offside`, `yellow card`, `penalty won`, `penalty lost`
- Changes: `substitution`

### Interface
- The builder is **CLI-only** (`src/cli.ts` via `pnpm prepare`, `pnpm build:story`, etc.). No HTTP server or `src/index.ts`.

### Errors
- File read/parse in `src/load-data.ts` throws clear messages (missing file, invalid JSON).
- The CLI catches errors once at the boundary; pipeline code throws with readable messages.

### Player and team resolution
- Team IDs resolve via `matchInfo.contestant` (`shortName`, e.g. "Celtic").
- Player IDs resolve via `data/celtic-squad.json` and `data/kilmarnock-squad.json` using `matchName`.
- Unknown IDs fall back to the raw ID so downstream code still has a value.

## Pack structure and invariants

- Generated output validates against `schema/story.schema.json`.
- Story schema now requires only `story_id`, which matches the generated output and example pack.
- `created_at` is written as an ISO-8601 timestamp.
- `source` is taken from the exact `matchEventsPath` passed into `prepareEvents()`, so metadata always reflects the input file used.
- `buildStory()` always puts a single `cover` page at index 0.
- Ranked highlights become `highlight` pages (`minute`, `headline`, `caption`); if none exist, an `info` page with "No highlights" is added.
- When highlights exist, a closing `info` page ("Full-time") is appended.

### Captions
- `caption` on highlight pages is the raw feed comment (or a short fallback when missing).
- `ai_caption` is generated via OpenRouter during `pnpm build:story` when `OPENROUTER_API_KEY` (or `API_KEY`) is set; omitted with a warning when absent.
- `OPENROUTER_DELAY_MS` pauses between highlight calls; 429 responses retry with a short wait.
- The preview toggle switches display only — it does not change the saved story pack.

### Images
- Page `image` paths are relative to `preview/` (e.g. `../assets/21522436.jpg`).
- `loadAssetCatalog()` reads `assets/asset_descriptions.json`; `buildStory()` matches photos by player surname, event type, and scoreline text ("make it 4-0").
- Cover uses the first pre-match walkout photo in the catalog; highlights prefer goal/penalty celebration shots, then "in action" frames for the same player.
- Highlight pages only use images when the catalog has a direct enough same-team, same-player match; otherwise the page is left without an `image` rather than borrowing a possibly misleading photo from a different moment.

## What I would do with 2 more hours
- Make highlight-image matching more dynamic. Right now it leans on a few hardcoded text checks like player surname, penalty wording, goal wording, and scoreline phrases, so the next step would be to score several signals together and only allow same-sequence photo reuse when the match is still strong enough to feel trustworthy.
- Make AI captions more reproducible by caching or persisting generated captions across rebuilds. That would avoid unnecessary repeat model calls, make outputs easier to compare between runs, and reduce noise during evaluation.
- Improve the preview so pages without images still feel intentional. A clearer empty-image state, slightly better spacing, and a visible caption-source label would make it easier to understand whether the text came from the raw feed or the AI step.
- Strengthen the automated tests around ranking config and output limits. I would add a focused check that the active `weights.json` stays aligned with the documented example values where intended, plus a story-level assertion that the final highlight count and ordering stay correct when `max_pages` changes.
