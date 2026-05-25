# Caption evaluation

AI captions are generated at build time via OpenRouter (`pnpm build:story`) and stored as `ai_caption` alongside the raw feed `caption`. This document describes how caption quality was checked.

## Method

Automated checks in `src/eval-captions.ts` (run with `pnpm eval:captions`). The script loads `out/story.json`, pairs each highlight page with its ranked source event, and scores both caption types on three factual fields:

| Check | Pass when |
|-------|-----------|
| **Minute** | Caption text mentions the event minute (e.g. `92'`, `92nd minute`), or the page `minute` matches the event |
| **Player** | Caption text contains the player’s surname (e.g. `Engels` from `A. Engels`) |
| **Score** | For goals, caption reflects the scoreline parsed from the feed (e.g. `4-0` from `Goal! Celtic 4, Kilmarnock 0`) |

A row **passes** only when all three checks are true. Results are written to `out/eval-captions.json` with separate summaries for `feed` and `ai` captions.

If any row fails, `pnpm eval:captions` exits with code **1** so it can act as a simple CI quality gate. The story pack on disk is not modified — you inspect `out/eval-captions.json` to see which `checks` failed.

## Results (Celtic vs Kilmarnock sample)

| Source | Passed | Pass rate |
|--------|--------|-----------|
| Feed (`caption`) | 7/7 | 100% |
| AI (`ai_caption`) | 7/7 | 100% |

Feed captions often pass because the official comment already includes player and score; the page `minute` field also satisfies the minute check when the feed text omits it. AI captions add short, slide-friendly wording with minute and context spelled out explicitly.

## Before / after examples

### 1. Penalty goal — A. Engels (92')

**Feed (`caption`):**
> Goal! Celtic 4, Kilmarnock 0. Arne Engels (Celtic) converts the penalty with a right footed shot to the bottom left corner.

**AI (`ai_caption`):**
> A. Engels seals the victory in the 92nd minute with a penalty, making it 4-0 to Celtic! He coolly slotted the ball into the bottom left corner.

The feed line is accurate but reads like a data feed. The AI version keeps the facts (player, minute, score) in a shorter highlight voice.

### 2. Penalty lost — J. Brown (91')

**Feed (`caption`):**
> Penalty conceded by James Brown (Kilmarnock) after a foul in the penalty area.

**AI (`ai_caption`):**
> Heartbreak for Kilmarnock! J. Brown missed a penalty in the 91st minute.

The feed text does not state the minute; the AI caption adds `91st minute` and a clearer narrative hook for the slide.

### 3. Goal — J. Kenny (9')

**Feed (`caption`):**
> Goal! Celtic 1, Kilmarnock 0. Johnny Kenny (Celtic) left footed shot from very close range to the bottom left corner. Assisted by Reo Hatate.

**AI (`ai_caption`):**
> J. Kenny put Celtic ahead in the 9th minute with a close-range finish, making it 1-0. Reo Hatate provided the assist for the goal.

Both include player and score; the AI caption leads with the story beat (`put Celtic ahead in the 9th minute`) instead of the raw Opta-style opener.

## When a check fails

Typical causes:

- **Minute** — caption text never mentions the minute (feed rows often still pass because the page `minute` matches the event).
- **Player** — surname missing or mismatched (e.g. `James Brown` in feed vs `Brown` in the check).
- **Score** — goal event but no scoreline like `4-0` in the caption text.

A `--fix` mode that re-calls the LLM for failed `ai_caption` rows could be added later; it was left out here to keep the eval script small and focused on measurement.

## How to reproduce

```bash
pnpm build:story      # generates out/story.json with ai_caption fields
pnpm eval:captions    # writes out/eval-captions.json
```

If `out/story.json` is missing, `eval:captions` builds a pack first (requires `OPENROUTER_API_KEY` in `.env` for AI captions).
