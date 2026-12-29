-- Insurance is not sold or mentioned anywhere (no IRDAI tie-up). Package content loaded before this change said
-- "Visa fees and travel insurance" or listed "Travel insurance" among the exclusions: keep the rest of each line.
UPDATE "packages"
SET "exclusions" = ARRAY(
  SELECT trim(regexp_replace(e, '\s*(,|and)?\s*travel insurance', '', 'gi'))
  FROM unnest("exclusions") AS e
  WHERE trim(regexp_replace(e, '\s*(,|and)?\s*travel insurance', '', 'gi')) <> ''
)
WHERE EXISTS (SELECT 1 FROM unnest("exclusions") AS e WHERE e ILIKE '%insurance%');

UPDATE "packages"
SET "inclusions" = ARRAY(SELECT e FROM unnest("inclusions") AS e WHERE e NOT ILIKE '%insurance%')
WHERE EXISTS (SELECT 1 FROM unnest("inclusions") AS e WHERE e ILIKE '%insurance%');
