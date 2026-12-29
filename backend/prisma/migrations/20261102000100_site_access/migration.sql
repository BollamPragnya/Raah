-- Which services are offered, and which admin tabs each role sees.
CREATE TABLE "service_settings" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_settings_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "role_tab_access" (
    "role" TEXT NOT NULL,
    "tab" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_tab_access_pkey" PRIMARY KEY ("role","tab")
);

-- Bus and cabs are not offered yet; everything else stays as it is today. Self-drive is switched from the admin portal.
INSERT INTO "service_settings" ("key", "enabled") VALUES
  ('holidays', true), ('flights', true), ('hotels', true), ('cruises', true), ('experiences', true),
  ('destinations', true), ('offers', true), ('blog', true),
  ('bus', false), ('cabs', false), ('self_drive', true);
