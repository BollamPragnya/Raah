-- Reporting views (read-only). Applied by the `reporting_views` migration; keep this file and the
-- migration in sync (the migration is a copy). Days are IST calendar days.

CREATE OR REPLACE VIEW v_gmv_daily AS
SELECT
  (("confirmedAt" AT TIME ZONE 'Asia/Kolkata')::date)                                   AS day,
  COUNT(*)                                                                              AS bookings,
  COALESCE(SUM("totalPaise"), 0)::bigint                                                AS gmv_paise,
  COALESCE(SUM("refundedPaise"), 0)::bigint                                             AS refunded_paise,
  (COALESCE(SUM("totalPaise"), 0) - COALESCE(SUM("refundedPaise"), 0))::bigint          AS net_paise,
  COUNT(*) FILTER (WHERE status IN ('CANCELLED', 'REFUNDED'))                           AS cancelled
FROM bookings
WHERE "confirmedAt" IS NOT NULL
GROUP BY 1;

CREATE OR REPLACE VIEW v_booking_funnel_daily AS
SELECT
  (("createdAt" AT TIME ZONE 'Asia/Kolkata')::date)                                     AS day,
  COUNT(*)                                                                              AS started,
  COUNT(*) FILTER (WHERE "confirmedAt" IS NOT NULL)                                     AS confirmed,
  COUNT(*) FILTER (WHERE status = 'EXPIRED')                                            AS expired,
  ROUND(100.0 * COUNT(*) FILTER (WHERE "confirmedAt" IS NOT NULL) / NULLIF(COUNT(*), 0), 2) AS conversion_pct
FROM bookings
GROUP BY 1;

-- Open leads bucketed by age, with how long the first response took (minutes).
CREATE OR REPLACE VIEW v_lead_aging AS
SELECT
  l.id,
  l.phone,
  l.source,
  l.status,
  l."assigneeId"                                                                        AS assignee_id,
  l."createdAt"                                                                         AS created_at,
  (EXTRACT(EPOCH FROM (now() - l."createdAt")) / 60)::int                               AS age_minutes,
  CASE
    WHEN now() - l."createdAt" < interval '1 hour'  THEN '0_<1h'
    WHEN now() - l."createdAt" < interval '1 day'   THEN '1_<24h'
    WHEN now() - l."createdAt" < interval '3 days'  THEN '2_1-3d'
    WHEN now() - l."createdAt" < interval '7 days'  THEN '3_3-7d'
    ELSE '4_>7d'
  END                                                                                   AS age_bucket,
  (EXTRACT(EPOCH FROM (l."firstResponseAt" - l."createdAt")) / 60)::int                 AS first_response_minutes
FROM leads l
WHERE l.status NOT IN ('WON', 'LOST', 'DUPLICATE');
