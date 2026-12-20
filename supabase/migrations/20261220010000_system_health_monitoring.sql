create table if not exists public.system_health_runs (
  id uuid primary key default gen_random_uuid(),
  started_by uuid references auth.users(id) on delete set null,
  trigger_source text not null default 'manual' check (trigger_source in ('manual', 'scheduled', 'deployment')),
  scope text not null default 'all' check (scope in ('all', 'database', 'catalogue', 'commerce', 'customers', 'operations', 'integrations', 'mobile')),
  status text not null check (status in ('healthy', 'degraded', 'critical', 'unknown')),
  check_count integer not null default 0 check (check_count >= 0),
  issue_count integer not null default 0 check (issue_count >= 0),
  results jsonb not null default '[]'::jsonb check (jsonb_typeof(results) = 'array'),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.system_health_issues (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.system_health_runs(id) on delete cascade,
  check_id text not null,
  area text not null,
  severity text not null check (severity in ('degraded', 'critical')),
  title text not null,
  summary text not null,
  status text not null default 'open' check (status in ('open', 'resolved', 'accepted')),
  repair_key text check (repair_key is null or repair_key in ('reload_postgrest_schema')),
  created_at timestamptz not null default timezone('utc', now()),
  resolved_at timestamptz
);

create table if not exists public.system_repair_attempts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.system_health_runs(id) on delete set null,
  issue_id uuid references public.system_health_issues(id) on delete set null,
  repair_key text not null check (repair_key in ('reload_postgrest_schema')),
  status text not null check (status in ('started', 'verified', 'failed', 'rolled_back')),
  verification jsonb not null default '{}'::jsonb,
  actor_user_id uuid references auth.users(id) on delete set null,
  error_summary text,
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz
);

create table if not exists public.system_health_alerts (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid references public.system_health_issues(id) on delete cascade,
  severity text not null check (severity in ('degraded', 'critical')),
  title text not null,
  summary text not null,
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists system_health_runs_created_idx
  on public.system_health_runs(created_at desc);
create index if not exists system_health_issues_status_idx
  on public.system_health_issues(status, severity, created_at desc);
create index if not exists system_repair_attempts_created_idx
  on public.system_repair_attempts(started_at desc);
create index if not exists system_health_alerts_open_idx
  on public.system_health_alerts(severity, created_at desc)
  where acknowledged_at is null;

alter table public.system_health_runs enable row level security;
alter table public.system_health_issues enable row level security;
alter table public.system_repair_attempts enable row level security;
alter table public.system_health_alerts enable row level security;

revoke all on table public.system_health_runs from public, anon, authenticated;
revoke all on table public.system_health_issues from public, anon, authenticated;
revoke all on table public.system_repair_attempts from public, anon, authenticated;
revoke all on table public.system_health_alerts from public, anon, authenticated;
grant all on table public.system_health_runs to service_role;
grant all on table public.system_health_issues to service_role;
grant all on table public.system_repair_attempts to service_role;
grant all on table public.system_health_alerts to service_role;

create or replace function public.request_postgrest_schema_reload()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  notify pgrst, 'reload schema';
  return true;
end;
$$;

revoke all on function public.request_postgrest_schema_reload() from public, anon, authenticated;
grant execute on function public.request_postgrest_schema_reload() to service_role;
