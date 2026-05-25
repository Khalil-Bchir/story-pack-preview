# AI Usage

## Where AI helped

- **TypeScript types** — generated from the provided JSON files and schema examples (fully AI-generated, no manual edits needed).
- **Pipeline optimisation** — the basic ingestion pipeline was drafted manually first, then AI was used to refine and optimise each step (load, filter, normalize, rank, build).
- **Tests** — written by AI based on instructions about what invariants to cover and what results to expect.
- **Preview (index.html)** — AI rendered the story pack viewer and handled UX enhancements like keyboard nav, progress dots, and the AI caption toggle.
- **Optional stretch features** — Gemini integration, eval script, and weights-based ranking were all built with AI assistance.
- **Documentation** — DECISIONS.md and README.md were written with AI based on decisions and context provided manually.

## Prompts and strategies that worked

- Describing the pipeline steps in plain terms first (load, filter, normalize, rank, build) before asking AI to implement anything — this kept the output focused and not over-engineered.
- Providing the exact JSON structure I wanted as output before asking AI to write the builder — this avoided back and forth on shape.
- Asking Claude to find the best approach first, then using Cursor to apply it — separating thinking from implementation worked well.
- Reviewing every function AI produced and pushing back when it was too complex or not what was needed.

## Verification steps

- Manually reviewed every function AI produced to check it matched the intended behaviour.
- Ran `pnpm build:story` and inspected `out/story.json` after each change to verify the output shape and content.
- Ran `pnpm eval:captions` to confirm AI captions contain the correct minute, player, and score — 7/7 passed.
- Ran the test suite to confirm key invariants hold (cover page present, no duplicates, required fields present, fallback page when no highlights).

## Cases where I chose not to use AI

- **Initial pipeline design** — the overall structure (what steps exist, what order, what each step is responsible for) was planned manually before writing any code. AI was not involved in this decision-making phase.
- **Task breakdown and planning** — breaking the brief into discrete tasks and deciding what to build first was done manually by reading and analysing the brief.
- **Heuristic logic** — the initial draft of the ranking heuristic (goals rank higher, late minute bonus, deduplication) was reasoned through manually before AI was asked to implement it.