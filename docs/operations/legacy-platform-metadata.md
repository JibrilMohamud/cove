# Legacy platform metadata after source-folder cleanup

Cove no longer tracks the source directories `.lovable/`, `.openai/` or
`config/integrations/`.

The existing Sites packaging identity is preserved in
`scripts/legacy-sites-metadata.mjs` (project ID unchanged; D1 binding `DB`,
R2 binding `BUCKET`). The build writes it directly into the generated
`dist/.openai/hosting.json` and stages `dist/.openai/drizzle/`. The generated
directory is ignored by Git and does not restore any deleted source folder.

The former Lovable template was `tanstack_start_ts_current` with revision
`tanstack_start_ts_current-219b062142fe` (schema version 1). It is retained
here as historical documentation, not as an active integration config.
An external Lovable editor may require separate project reassociation.
Existing runtime/editor dependencies and `AGENTS.md` remain unchanged.

This source cleanup does not deploy an application, alter production
Cloudflare or Vercel routing, change credentials, or enable payments.
