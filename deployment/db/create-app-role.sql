-- Creates the role the API, worker and realtime processes should connect as once Row-Level Security is switched on.
-- The owner role (POSTGRES_USER) keeps running migrations; this role cannot bypass RLS and cannot change the schema.
--
-- Run ONCE, as the Postgres superuser, after replacing the password:
--   docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
--     -v app_password="'a-long-random-password'" -f - < deployment/db/create-app-role.sql
-- Then set APP_DB_PASSWORD=... in .env (docker-compose.yml builds TENANT_DATABASE_URL from it).
-- The role MUST be called anytymfly_app: the Row-Level Security policies recognise it by name and refuse it platform access.
-- Run it before the first API start with RLS_MODE=enforce; it also switches RLS on (idempotent) for tables that exist.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anytymfly_app') THEN
    CREATE ROLE anytymfly_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;
ALTER ROLE anytymfly_app PASSWORD :app_password;

GRANT CONNECT ON DATABASE :"DBNAME" TO anytymfly_app;
GRANT USAGE ON SCHEMA public TO anytymfly_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anytymfly_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anytymfly_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anytymfly_app;
-- Tables created by later migrations (run by the owner role) are granted automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anytymfly_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO anytymfly_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anytymfly_app;

-- The ledger stays append-only for the app role as well as by trigger.
REVOKE UPDATE, DELETE, TRUNCATE ON tenant_ledger_entries FROM anytymfly_app;

-- Switch Row-Level Security on (and FORCE it) for every tenant-owned table. Safe to repeat.
SELECT tenant_rls_enable();
