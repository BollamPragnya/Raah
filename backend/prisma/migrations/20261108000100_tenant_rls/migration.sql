-- Row-Level Security for tenant-owned tables.
--
-- This migration CREATES the policies but does NOT turn RLS on: until it is enabled the policies are inert, so deploying
-- it changes nothing. Turn it on (and off again) with:   SELECT tenant_rls_enable();   SELECT tenant_rls_disable();
-- Do that only when (1) the application connects as a role that cannot bypass RLS (deployment/db/create-app-role.sql)
-- and (2) every database path sets its tenant context. See docs/b2b/multi-tenant-security.md.
--
-- Context is transaction-local:   SELECT set_config('app.tenant_id', '<uuid>', true);    -- a tenant request
--                                 SELECT set_config('app.platform', 'on', true);          -- audited platform staff / jobs
-- No context = no rows on tenant-only tables (deny by default).

CREATE FUNCTION app_current_tenant() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app_is_platform() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT COALESCE(current_setting('app.platform', true), '') = 'on' $$;

-- Tables only tenant code and platform finance touch: a row is visible to its own tenant, or to platform context.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'branches', 'tenant_customers', 'tenant_leads', 'tenant_lead_activities',
    'tenant_wallets', 'tenant_ledger_entries', 'booking_commissions', 'tenant_invoices', 'tenant_payouts',
    'tenant_markup_rules', 'tenant_subscriptions', 'tenant_commercial_terms'
  ] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (app_is_platform() OR "tenantId" = app_current_tenant()) WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

-- Bookings are shared with AnytymFly's own B2C flows, which carry no tenant context: they keep working. A request that
-- DOES carry a tenant context sees only that tenant's bookings and can only write its own.
CREATE POLICY tenant_isolation ON bookings
  USING (app_current_tenant() IS NULL OR app_is_platform() OR "tenantId" = app_current_tenant())
  WITH CHECK (app_current_tenant() IS NULL OR app_is_platform() OR "tenantId" = app_current_tenant());

-- tenant_memberships / tenant_invites are read while authenticating (before any context exists) and are deliberately left out.

CREATE FUNCTION tenant_rls_tables() RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['branches', 'tenant_customers', 'tenant_leads', 'tenant_lead_activities', 'tenant_wallets', 'tenant_ledger_entries',
               'booking_commissions', 'tenant_invoices', 'tenant_payouts', 'tenant_markup_rules', 'tenant_subscriptions',
               'tenant_commercial_terms', 'bookings']
$$;

CREATE FUNCTION tenant_rls_enable() RETURNS void LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY tenant_rls_tables() LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

CREATE FUNCTION tenant_rls_disable() RETURNS void LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY tenant_rls_tables() LOOP
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
