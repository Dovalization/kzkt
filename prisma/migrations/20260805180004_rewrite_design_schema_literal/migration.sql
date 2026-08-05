-- The column rename moved the bytes; this moves what they say. Every stored
-- design carries its own `schema` field, and the literal was renamed with the
-- type — so without this, `Design.parse` rejects every row written before today.
UPDATE "designs"
SET "design" = jsonb_set("design", '{schema}', '"sdc/design@1"')
WHERE "design" ->> 'schema' = 'sdc/scene@1';
