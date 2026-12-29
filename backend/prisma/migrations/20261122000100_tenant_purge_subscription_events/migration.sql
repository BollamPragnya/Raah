-- Permanently deleting a business that never did anything (TenantsService.remove) cascades to its subscription_events,
-- which the append-only trigger refused, so the delete failed with a 500. The history stays append-only for everything
-- else: rows may only be deleted inside the deliberate purge, which sets a transaction-local flag after it has checked
-- that the business has no bookings, money, agreements or deposits.
CREATE OR REPLACE FUNCTION "subscription_events_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND COALESCE(current_setting('app.purge_tenant', true), '') = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER "subscription_events_no_change" ON "subscription_events";
CREATE TRIGGER "subscription_events_no_change" BEFORE UPDATE OR DELETE ON "subscription_events" FOR EACH ROW EXECUTE FUNCTION "subscription_events_guard"();
