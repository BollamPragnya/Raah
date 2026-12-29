-- The acceptance evidence (who typed what, from where) is as fixed as the document itself.
CREATE OR REPLACE FUNCTION "agreement_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'agreements are never deleted'; END IF;
  IF NEW."fileKey" <> OLD."fileKey" OR NEW."sha256" <> OLD."sha256" OR NEW."version" <> OLD."version" OR NEW."title" <> OLD."title" OR NEW."kind" <> OLD."kind" OR NEW."tenantId" <> OLD."tenantId" THEN
    RAISE EXCEPTION 'an agreement document cannot be changed';
  END IF;
  IF OLD."status" IN ('ACCEPTED','SUPERSEDED') AND (
       NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt" OR NEW."acceptedBy" IS DISTINCT FROM OLD."acceptedBy" OR NEW."acceptedByName" IS DISTINCT FROM OLD."acceptedByName"
    OR NEW."acceptedIp" IS DISTINCT FROM OLD."acceptedIp" OR NEW."acceptedUserAgent" IS DISTINCT FROM OLD."acceptedUserAgent"
    OR NEW."acceptedSha256" IS DISTINCT FROM OLD."acceptedSha256" OR NEW."termsSnapshot" IS DISTINCT FROM OLD."termsSnapshot") THEN
    RAISE EXCEPTION 'an accepted agreement cannot be changed';
  END IF;
  IF OLD."status" IN ('SUPERSEDED','VOID') AND NEW."status" <> OLD."status" THEN RAISE EXCEPTION 'this agreement is closed'; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
