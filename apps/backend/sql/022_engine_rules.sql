-- v1.4 P0, DATA-03: the engine's rules live in the database, versioned, and
-- every engine run is recorded.
--
--   rule_versions   every threshold, cap and window the behavioural engine
--                   uses, as one JSON document per ruleset and version. One
--                   version per ruleset is active. Changing a threshold is a
--                   new row here, never an app release, and every engine
--                   output names the version that made it.
--   engine_runs     one row per engine job: what started it, the rule version,
--                   a hash of its inputs, how long it took and how it ended.
--                   (user, trigger, inputs hash) is unique, so the same job
--                   never runs twice.
--
-- Version 1 below is the engine blueprint (29-30 Oct 2026) and the tech spec
-- (14 Dec 2026). The backend keeps the same values as its fallback
-- (app/features/engine/rules.py); a test checks the two match.
--
-- Run in the Supabase SQL editor after 021_ledger_history.sql. Idempotent -
-- safe to re-run.

begin;

create table if not exists public.rule_versions (
  id          uuid        primary key default gen_random_uuid(),
  ruleset     text        not null check (ruleset ~ '^[a-z_]{1,40}$'),
  version     int         not null check (version >= 1),
  rules       jsonb       not null check (jsonb_typeof(rules) = 'object'),
  -- What changed and who approved it.
  notes       text        check (notes is null or char_length(notes) <= 500),
  active      boolean     not null default false,
  created_at  timestamptz not null default now(),
  unique (ruleset, version)
);

-- At most one active version per ruleset.
create unique index if not exists rule_versions_active_uidx
  on public.rule_versions (ruleset) where active;

create table if not exists public.engine_runs (
  id            uuid        primary key default gen_random_uuid(),
  user_id       uuid        not null references public.users (id) on delete cascade,
  trigger       text        not null check (trigger in (
                  'entry_saved', 'assessment', 'nightly', 'feedback', 'inactivity', 'manual'
                )),
  ruleset       text        not null default 'engine',
  rule_version  int         not null,
  inputs_hash   text        not null check (char_length(inputs_hash) between 8 and 128),
  status        text        not null default 'running' check (status in ('running', 'ok', 'failed', 'skipped')),
  error         text        check (error is null or char_length(error) <= 500),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  duration_ms   int         check (duration_ms is null or duration_ms >= 0),
  unique (user_id, trigger, inputs_hash)
);

create index if not exists engine_runs_user_idx on public.engine_runs (user_id, started_at desc);
create index if not exists engine_runs_failed_idx on public.engine_runs (started_at desc) where status = 'failed';

-- Version 1 of the engine rules. Kept as written if it is already there.
insert into public.rule_versions (ruleset, version, rules, notes, active)
values (
  'engine', 1,
  $json${
    "patterns": {
      "window_days": 42,
      "emerging": {"occurrences": 2, "iso_weeks": 2},
      "established": {"occurrences": 4, "iso_weeks": 2, "active_week_share": 0.5},
      "points_per_pattern": 3,
      "dimension_cap": 10
    },
    "coverage": {
      "healthy": {"logging_days": 4, "median_delay_days": 0, "categorised_share": 0.9, "max_gap_days": 4},
      "weak": {"logging_days": 2, "median_delay_days": 3, "categorised_share": 0.7, "max_gap_days": 7}
    },
    "archetype": {"stability_days": 14},
    "gate": {"today_cards_per_day": 1, "proactive_per_week": 3},
    "notifications": {
      "pushes_per_day": 2,
      "quiet_start": "22:00",
      "quiet_end": "08:00",
      "priority": ["khata_or_bill_due", "log_reminder", "salary_day", "milestone", "streak", "spending", "inactive"]
    },
    "log_reminder": {"default_time": "21:00", "quiet_fallback": "21:45", "backoff_after": 3},
    "jobs": {"debounce_seconds": 30, "nightly_at": "02:00"}
  }$json$::jsonb,
  'Engine blueprint (29-30 Oct 2026) and tech spec (14 Dec 2026).',
  true
)
on conflict (ruleset, version) do nothing;

alter table public.rule_versions enable row level security;
alter table public.engine_runs enable row level security;
revoke all on table public.rule_versions, public.engine_runs from anon, authenticated;
grant select, insert, update on table public.rule_versions, public.engine_runs to service_role;

commit;
