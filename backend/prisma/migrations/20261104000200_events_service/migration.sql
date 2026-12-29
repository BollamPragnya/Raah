-- The Events section can be switched on and off like any other service.
INSERT INTO "service_settings" ("key", "enabled") VALUES ('events', true)
  ON CONFLICT ("key") DO NOTHING;
