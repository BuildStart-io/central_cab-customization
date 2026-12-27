-- ============================================================================
-- 03_cron.sql — scheduled jobs for central_cab (safety net + follow-ups).
-- Tenant-isolated job names and suffixed function endpoints.
-- Requires pg_cron + pg_net. Run as superuser on your self-hosted Postgres.
--
-- Replace:
--   <FUNCTIONS_URL>  e.g. http://api-gw:8000/functions/v1   (inside docker)
--   <SERVICE_ROLE_KEY>
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'drain-message-queue-central_cab') THEN
    PERFORM cron.unschedule('drain-message-queue-central_cab');
  END IF;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'send-followups-central_cab') THEN
    PERFORM cron.unschedule('send-followups-central_cab');
  END IF;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'send-broadcast-central_cab') THEN
    PERFORM cron.unschedule('send-broadcast-central_cab');
  END IF;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'send-trip-reminders-central_cab') THEN
    PERFORM cron.unschedule('send-trip-reminders-central_cab');
  END IF;

  -- Clean up any obsolete un-suffixed / old test job names if they exist
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'drain-central-cab-queue') THEN
    PERFORM cron.unschedule('drain-central-cab-queue');
  END IF;
END $$;

-- Queue drainer safety net for central_cab. webhook-wsender-central_cab already fires
-- process-message-central_cab immediately on each inbound message; this catches anything left behind.
SELECT cron.schedule(
  'drain-message-queue-central_cab',
  '* * * * *',
  $$
  SELECT net.http_post(
    url     := '<FUNCTIONS_URL>/process-message-central_cab',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer <SERVICE_ROLE_KEY>"}'::jsonb,
    body    := '{"trigger":"cron"}'::jsonb
  );
  $$
);

-- Driver group broadcast queue drainer safety net (prevents batches > batchSize from sitting pending for days).
SELECT cron.schedule(
  'send-broadcast-central_cab',
  '* * * * *',
  $$
  SELECT net.http_post(
    url     := '<FUNCTIONS_URL>/send-broadcast-central_cab',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer <SERVICE_ROLE_KEY>"}'::jsonb,
    body    := '{"trigger":"cron"}'::jsonb
  );
  $$
);

-- Inactivity & follow-ups for central_cab.
SELECT cron.schedule(
  'send-followups-central_cab',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url     := '<FUNCTIONS_URL>/send-followups-central_cab',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer <SERVICE_ROLE_KEY>"}'::jsonb,
    body    := '{}'::jsonb
  );
  $$
);

-- 2-day advance Trip Reminders for central_cab (Daily 08:30 AM Sri Lanka Time = 03:00 UTC).
SELECT cron.schedule(
  'send-trip-reminders-central_cab',
  '0 3 * * *',
  $$
  SELECT net.http_post(
    url     := '<FUNCTIONS_URL>/send-trip-reminders-central_cab',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer <SERVICE_ROLE_KEY>"}'::jsonb,
    body    := '{"trigger":"cron"}'::jsonb
  );
  $$
);

-- Inspect:  SELECT jobid, jobname, schedule FROM cron.job;
-- Remove:   SELECT cron.unschedule('drain-message-queue-central_cab');
