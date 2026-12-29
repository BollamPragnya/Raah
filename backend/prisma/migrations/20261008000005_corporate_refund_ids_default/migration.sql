-- Existing rows were created without the list; make them (and future rows) an empty list.
UPDATE "corporate_charges" SET "refundIds" = ARRAY[]::TEXT[] WHERE "refundIds" IS NULL;
ALTER TABLE "corporate_charges" ALTER COLUMN "refundIds" SET DEFAULT ARRAY[]::TEXT[];
