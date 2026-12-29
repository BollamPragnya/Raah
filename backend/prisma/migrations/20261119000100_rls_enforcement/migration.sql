-- Phase 11: Row-Level Security that cannot be switched on from inside a tenant request.
--
-- Two kinds of connection exist (see PrismaService):
--   * the main connection (staff, customers, jobs, events): the table owner / a role with BYPASSRLS; sees every row;
--   * the tenant connection: the `anytymfly_app` role, which can never bypass RLS and can never act as the platform.
-- A tenant request sets `app.tenant_id` (and `app.branch_id` for a branch-limited member) inside its own transaction.

-- Only the main connection may claim platform access. A request that somehow ran `set_config('app.platform','on')` on the tenant
-- connection gets nothing from it: the role itself is the proof, not a setting anyone can write.
CREATE OR REPLACE FUNCTION app_is_platform() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('app.platform', true), '') = 'on'
     AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolname = 'anytymfly_app')
$$;

-- A malformed tenant id must mean "no tenant", never an error that skips the check or a cast that widens access.
CREATE OR REPLACE FUNCTION app_current_tenant() RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE v text := NULLIF(current_setting('app.tenant_id', true), '');
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  RETURN v::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN '00000000-0000-0000-0000-000000000000'::uuid; -- matches no row
END $$;

CREATE OR REPLACE FUNCTION app_current_branch() RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE v text := NULLIF(current_setting('app.branch_id', true), '');
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  RETURN v::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN '00000000-0000-0000-0000-000000000000'::uuid;
END $$;

-- bookings: AnytymFly's own B2C flows (no tenant context) must keep working on the main connection. On the TENANT connection
-- "no context" now means no rows: the old `app_current_tenant() IS NULL` allowance is gone.
DROP POLICY IF EXISTS tenant_isolation ON bookings;
CREATE POLICY tenant_isolation ON bookings
  USING (app_is_platform() OR "tenantId" = app_current_tenant())
  WITH CHECK (app_is_platform() OR "tenantId" = app_current_tenant());

-- Branch-limited members see their own branch only, enforced by the database as well as by the services.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_customers','tenant_leads','bookings','partner_quotations'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS branch_limit ON %I', t);
    EXECUTE format('CREATE POLICY branch_limit ON %I AS RESTRICTIVE USING (app_current_branch() IS NULL OR app_is_platform() OR "branchId" = app_current_branch()) WITH CHECK (app_current_branch() IS NULL OR app_is_platform() OR "branchId" = app_current_branch())', t);
  END LOOP;
END $$;

-- Turn RLS on (and FORCE it, so even the table owner is subject unless it is a superuser / BYPASSRLS role) once the tenant role
-- exists. Without that role nothing would be able to use the tenant connection, so enabling is left to the operator
-- (deployment/db/create-app-role.sql, then SELECT tenant_rls_enable()) and the API refuses to start in `enforce` mode until it is done.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anytymfly_app') THEN
    PERFORM tenant_rls_enable();
  END IF;
END $$;
