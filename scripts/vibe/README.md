# Cove's own literary-vibe model

A small, inspectable model that gives every book (and every passage the reader
opens) a musical character without paying for new language-model calls. It is
distilled from the literary analyses Cove already paid for.

## Pieces

| File                                                 | Role                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/features/fore/vibe/lexicon.ts`                  | Cove's own English cue-word list (32 families) and the scene phrases the audio analyzer scores                |
| `src/features/fore/vibe/text-features.ts`            | 48 fixed measurements of a passage (16 style + 32 word-list rates), passage splitting, URL encoding           |
| `src/features/fore/vibe/model.ts`                    | Linear heads: catalog prior (subjects, shelves, description) and text model (measurements + prior)            |
| `src/features/fore/vibe/vibe-model.json`             | Trained weights; only heads that passed held-out tests are `shipped`                                          |
| `src/features/fore/vibe/arc.ts`, `context.server.ts` | Book vibe, chapter anchor and passage arc for the playlist route                                              |
| `src/features/fore/vibe/chapter-signal.ts`           | Reader-side measurement: chapter text stays on the device; only numbers are sent                              |
| `scripts/soundtracks/scene-phrases.json`             | Generated from the lexicon (`npx tsx scripts/vibe/export-scenes.ts`); CLAP scores each recording against them |
| `scripts/vibe/evaluation.json`                       | Held-out metrics for every head                                                                               |

## Rebuilding (free; reads only)

1. **Labels.** One compact line per analyzed book, computed from the stored
   `literary_profiles.profile_json` (status `analyzed`) with the same target
   rules the trainer uses (`compactTargets` in `train-vibe-model.ts`):
   `id|isolated|energy|conf|tension|conf|valence|conf|moodBits:conf|nuanceBits:conf|dense`.
   Mood/nuance bits are `retrievalMoodLabels` / `semanticAffinity > 0.65` against
   the CLAP vocabularies, in `MOOD_LABELS` / `NUANCE_LABELS` order. Books whose
   public profile is current can be labelled from the public endpoint instead.
2. **Text.** `LABELS=labels.txt npx tsx scripts/vibe/collect-training-data.ts ids.txt chapter-ids.txt train.jsonl`
   fetches catalog detail and the public EPUB, splits it with the production
   extractor, and keeps the same excerpts the paid analysis saw.
3. **Train.** `npx tsx scripts/vibe/train-vibe-model.ts train.jsonl` writes the
   model and `evaluation.json`.

## How it is evaluated

Five folds grouped by book (a book's chapters never straddle train and test),
nested selection of the ridge strength, and Platt calibration for labels. A head
ships only if, on held-out books:

- numeric heads: Pearson r ≥ 0.25 and lower error than predicting the mean;
- label heads: AUC ≥ 0.65 with at least 25 positive books.

Confidence attached to a prediction is derived from that held-out skill and is
capped at 0.6, so a paid analysis (when present) always counts for more.
Passage-to-passage movement within a chapter is scaled by the measured
within-book calibration slope, and only energy, tension and valence move per
passage (held-out within-book mood skill is weak; moods stay at chapter level).

## Where paid analysis still runs

Paid overviews (Workers AI) run only for books readers actually open:

- Opening the soundtrack of a book that only has an estimate adds one row to
  `literary_demand` (migration 0096): product, edition, first request, number
  of days requested. No reader identity is stored.
- The isolated handoff Worker prepares evidence for those books, and the
  isolated inference Worker queues them, in first-requested order. Their
  cursors live in the isolated database (`infra/content-budget/0011`); they never
  write the primary database. Without the migrations nothing is seeded.
- The catalog-wide walk resumes only if an operator sets
  `cove_runtime_config.literary_demand_only = '0'`.
- `literary_demand_min_days` (default 1) can require repeat interest first.

Every model call reserves its worst-case neurons (full prompt plus the 2,400
token output limit) in `literary_neuron_budget` before it runs. The reservation
is then settled down to the provider-reported or estimated usage. The daily
cap is `literary_daily_neurons`, clamped to at most 9,000, inside the 10,000
per day free allocation. A model with no price in `LITERARY_MODEL_NEURONS`
cannot be called. If the ledger is missing, the call is refused rather than
made without a limit.

The overview prompt and output schema are unchanged (`cove-literary-v3`).
Stored outputs average about 1.2 kB, roughly 400 tokens and 40% of a call's
neurons. Shrinking them, or changing the model, would change the fingerprint
of every analyzed book and mark all of them stale. Under a cap inside the free
allocation, neither would lower spend; either would only raise books per day.
