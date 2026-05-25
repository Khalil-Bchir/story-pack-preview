# Storyteller Highlights Builder

Project brief and repository scaffold notes live in `README.md`. This file is the project-specific quickstart for cloning, installing, running, and testing the current implementation.

## Prerequisites

- Node.js 20+
- `pnpm`
- Optional: an OpenRouter API key if you want `ai_caption` fields in the generated story pack

## Clone and install

```bash
git clone https://github.com/Khalil-Bchir/story-pack-preview.git
cd story-pack-preview
pnpm install
```

## Environment setup

AI captions are optional. If you want them enabled, create a `.env` file from `.env.example` and fill in your OpenRouter key:

```bash
cp .env.example .env
```

If you skip this step, the story builder still works, but `ai_caption` will be omitted.

## Run the project

### Prepare the events summary

```bash
pnpm prepare
```

This loads and normalizes `data/match_events.json`, resolves team and player names, and prints a short summary of the highlight-eligible input.

### Build the story pack

```bash
pnpm build:story
```

This generates `out/story.json`.

### Strict validation mode

```bash
pnpm prepare:strict
```

This fails if any included event is missing a usable match clock.

### Benchmark the pipeline

```bash
pnpm benchmark
```

## Preview the output

1. Run `pnpm build:story`.
2. Open `preview/index.html` in your browser.
3. Load `out/story.json` from the file picker.

## Test everything

Run the full verification flow:

```bash
pnpm typecheck
pnpm test
pnpm build:story
pnpm eval:captions
```

What each command checks:

- `pnpm typecheck` validates the TypeScript code.
- `pnpm test` runs the Vitest suite for event preparation and story pack invariants.
- `pnpm build:story` regenerates `out/story.json` from the current code and data.
- `pnpm eval:captions` checks factual quality of feed captions and AI captions in `out/story.json`.

## Output files

- `out/story.json` — generated story pack
- `out/eval-captions.json` — caption evaluation report

## Notes

- Ranking is configured in `weights.json`.
- Images are selected from `assets/` and written into the story pack as relative paths for the preview.
- If `OPENROUTER_API_KEY` is not set, the build still succeeds without `ai_caption`.
