-- Pull routing: each consultant works one request at a time and takes the next from the team queue when it is
-- closed or parked for a follow-up. Managers can still raise the number per consultant.
ALTER TABLE "consultant_profiles" ALTER COLUMN "maxOpen" SET DEFAULT 1;
UPDATE "consultant_profiles" SET "maxOpen" = 1 WHERE "maxOpen" = 25;
