-- Global Event Experience Engine
-- Additive foundation. Existing storefront promotions and the original Dantown theme remain unchanged.

do $$ begin
  create type public.event_campaign_status as enum (
    'DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'EXPIRED', 'ARCHIVED'
  );
exception when duplicate_object then null;
end $$;

create table if not exists public.event_themes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (length(btrim(slug)) between 1 and 80),
  name text not null check (length(btrim(name)) between 1 and 120),
  description text not null default '',
  template_key text not null default 'custom',
  palette jsonb not null default '{}'::jsonb,
  typography jsonb not null default '{}'::jsonb,
  decorations jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  version integer not null default 1,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.event_campaigns (
  id uuid primary key default gen_random_uuid(),
  theme_id uuid not null references public.event_themes(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  slug text not null unique check (length(btrim(slug)) between 1 and 100),
  status public.event_campaign_status not null default 'DRAFT',
  priority integer not null default 100 check (priority between 0 and 10000),
  starts_at timestamptz,
  ends_at timestamptz,
  emergency_disabled boolean not null default false,
  timezone text not null default 'Africa/Nairobi',
  config jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint event_campaign_window_check
    check (starts_at is null or ends_at is null or ends_at >= starts_at)
);

create table if not exists public.event_theme_versions (
  id uuid primary key default gen_random_uuid(),
  theme_id uuid not null references public.event_themes(id) on delete cascade,
  version integer not null,
  snapshot jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  unique(theme_id, version)
);

create table if not exists public.event_audit_logs (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid references public.event_campaigns(id) on delete set null,
  theme_id uuid references public.event_themes(id) on delete set null,
  action text not null check (length(btrim(action)) between 1 and 80),
  metadata jsonb not null default '{}'::jsonb,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists event_campaign_active_idx
  on public.event_campaigns(status, priority desc, starts_at, ends_at)
  where not emergency_disabled;
create index if not exists event_theme_status_idx
  on public.event_themes(status, updated_at desc);
create index if not exists event_audit_created_idx
  on public.event_audit_logs(created_at desc);

alter table public.event_themes enable row level security;
alter table public.event_campaigns enable row level security;
alter table public.event_theme_versions enable row level security;
alter table public.event_audit_logs enable row level security;

revoke all on table public.event_themes from public, anon, authenticated;
revoke all on table public.event_campaigns from public, anon, authenticated;
revoke all on table public.event_theme_versions from public, anon, authenticated;
revoke all on table public.event_audit_logs from public, anon, authenticated;

grant select on table public.event_themes to anon, authenticated;
grant select on table public.event_campaigns to anon, authenticated;
grant all on table public.event_themes to service_role;
grant all on table public.event_campaigns to service_role;
grant all on table public.event_theme_versions to service_role;
grant all on table public.event_audit_logs to service_role;

drop policy if exists "published themes are publicly readable" on public.event_themes;
drop policy if exists "active campaigns are publicly readable" on public.event_campaigns;

create policy "published themes are publicly readable"
  on public.event_themes for select
  using (status = 'PUBLISHED');

create policy "active campaigns are publicly readable"
  on public.event_campaigns for select
  using (
    status = 'ACTIVE'
    and not emergency_disabled
    and (starts_at is null or starts_at <= timezone('utc', now()))
    and (ends_at is null or ends_at >= timezone('utc', now()))
  );
