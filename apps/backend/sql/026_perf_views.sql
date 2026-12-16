-- v1.4 P0, PERF-01: how fast CUE feels, from the event log (023).
--
--   perf_daily              per day (India time), platform and measure: how
--                           many, and the 50th / 75th / 95th percentile in ms.
--   request_failures_daily  per day: failed API calls by endpoint pattern and
--                           code (HTTP status, 'timeout' or 'network').
--
-- Measures in perf_daily:
--   cold_start         app_opened (start = cold): launch to the first screen
--   cold_to_today      screen_loaded (screen = today, cold): launch to Today
--                      showing its numbers - the headline target
--   load:<screen>      screen_loaded: opening a screen to its numbers showing
--
-- For the founder, in the Supabase SQL editor, e.g.
--   select * from perf_daily where day > current_date - 14 order by day desc, measure;
-- Nobody signed in to the app can read these (service role and the editor only).
--
-- Run in the Supabase SQL editor after 025_privacy.sql. Idempotent - safe to re-run.

begin;

create or replace view public.perf_samples
with (security_invoker = true) as
select
  (e.occurred_at at time zone 'Asia/Kolkata')::date as day,
  e.platform,
  e.app_version,
  m.measure,
  m.ms
from public.app_events e
cross join lateral (
  select 'cold_start'::text as measure, (e.props ->> 'ms')::numeric as ms
  where e.name = 'app_opened' and e.props ->> 'start' = 'cold'
    and jsonb_typeof(e.props -> 'ms') = 'number'
  union all
  select 'cold_to_today', (e.props ->> 'since_start_ms')::numeric
  where e.name = 'screen_loaded' and e.props ->> 'screen' = 'today'
    and jsonb_typeof(e.props -> 'since_start_ms') = 'number'
  union all
  select 'load:' || (e.props ->> 'screen'), (e.props ->> 'ms')::numeric
  where e.name = 'screen_loaded' and e.props ? 'screen'
    and jsonb_typeof(e.props -> 'ms') = 'number'
) m
-- Ten minutes or more is a phone left on a screen, not a load time.
where m.ms >= 0 and m.ms < 600000;

create or replace view public.perf_daily
with (security_invoker = true) as
select
  day,
  platform,
  measure,
  count(*) as samples,
  round(percentile_cont(0.50) within group (order by ms)) as p50_ms,
  round(percentile_cont(0.75) within group (order by ms)) as p75_ms,
  round(percentile_cont(0.95) within group (order by ms)) as p95_ms
from public.perf_samples
group by day, platform, measure;

create or replace view public.request_failures_daily
with (security_invoker = true) as
select
  (occurred_at at time zone 'Asia/Kolkata')::date as day,
  platform,
  props ->> 'endpoint' as endpoint,
  props ->> 'code' as code,
  count(*) as failures,
  count(distinct user_id) as people
from public.app_events
where name = 'request_failed'
group by 1, 2, 3, 4;

revoke all on table public.perf_samples, public.perf_daily, public.request_failures_daily
  from public, anon, authenticated;
grant select on table public.perf_samples, public.perf_daily, public.request_failures_daily
  to service_role;

commit;
