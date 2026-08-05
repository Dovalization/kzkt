-- The type this column holds was renamed `Scene` -> `Design`; the column follows.
-- RENAME COLUMN preserves the data, so saved designs survive untouched.
ALTER TABLE "designs" RENAME COLUMN "scene" TO "design";
