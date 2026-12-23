/** Writes the shared scene phrases the audio analyzer scores (single source: lexicon.ts). */
import { writeFileSync } from "node:fs";
import { LEXICON, LEXICON_VERSION } from "../../src/features/fore/vibe/lexicon";
const scenes = Object.fromEntries(LEXICON.filter((c) => c.scene).map((c) => [c.id, c.scene]));
const out = process.argv[2] ?? "scripts/soundtracks/scene-phrases.json";
writeFileSync(out, JSON.stringify({ version: LEXICON_VERSION, scenes }, null, 2) + "\n");
