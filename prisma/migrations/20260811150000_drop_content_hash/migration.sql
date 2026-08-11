-- The content hash is gone. Auditing it during Phase 15 found a six-character
-- badge in the design list was its only consumer: the value `saveDesign`
-- returned was never read, and `ShareBundle.contentHash` was declared and never
-- verified. `updated_at` covers what the badge showed, since autosave only
-- writes when the document actually changed.
--
-- The canonical FORM survives in `src/design/content-hash.ts` and is what the
-- diff and the solve cache always actually wanted; only the digest over it, and
-- this column, are dropped. Reverses invariant 11 — recorded in CLAUDE.md.
ALTER TABLE "designs" DROP COLUMN "content_hash";
