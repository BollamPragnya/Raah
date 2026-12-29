BEGIN;

CREATE SCHEMA IF NOT EXISTS retired_travel;

-- Keep the retired records available outside the application's public schema.
ALTER TABLE public.cruises DROP CONSTRAINT "cruises_destinationId_fkey";
ALTER TABLE public.properties DROP CONSTRAINT "properties_destinationId_fkey";
ALTER TABLE public.cruises SET SCHEMA retired_travel;
ALTER TABLE public.cruise_stops SET SCHEMA retired_travel;
ALTER TABLE public.cruise_cabins SET SCHEMA retired_travel;
ALTER TABLE public.properties SET SCHEMA retired_travel;
ALTER TABLE public.room_types SET SCHEMA retired_travel;
ALTER TABLE public.blogs SET SCHEMA retired_travel;
ALTER TABLE public.club_plans SET SCHEMA retired_travel;
ALTER TABLE public.club_memberships SET SCHEMA retired_travel;
ALTER TABLE public.club_seats SET SCHEMA retired_travel;
ALTER TABLE public.club_place_purchases SET SCHEMA retired_travel;

-- Keep the original cruise linkage for old batches without exposing it in the application.
CREATE TABLE retired_travel.cruise_batches AS
SELECT id AS batch_id, "cruiseId" AS cruise_id
FROM public.batches
WHERE "cruiseId" IS NOT NULL;

ALTER TABLE retired_travel.cruise_batches ADD PRIMARY KEY (batch_id);
ALTER TABLE public.batches DROP COLUMN "cruiseId";

COMMIT;
