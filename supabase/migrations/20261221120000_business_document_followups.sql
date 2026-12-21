create table if not exists public.business_document_followups (
  id uuid primary key default gen_random_uuid(),
  business_document_id uuid not null references public.business_documents(id) on delete restrict,
  scheduled_at timestamptz not null,
  note text not null check (length(btrim(note)) between 1 and 500),
  status text not null default 'PENDING' check (status in ('PENDING', 'COMPLETED', 'CANCELLED')),
  resolution_note text not null default '' check (length(resolution_note) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint business_document_followups_resolution_check check (
    (status = 'PENDING' and resolved_at is null)
    or (status in ('COMPLETED', 'CANCELLED') and resolved_at is not null)
  )
);

create index if not exists business_document_followups_due_idx
  on public.business_document_followups (scheduled_at, business_document_id)
  where status = 'PENDING';

create table if not exists public.business_document_followup_events (
  id uuid primary key default gen_random_uuid(),
  followup_id uuid not null references public.business_document_followups(id) on delete restrict,
  event_type text not null check (event_type in ('SCHEDULED', 'COMPLETED', 'CANCELLED')),
  note text not null default '' check (length(note) <= 500),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists business_document_followup_events_history_idx
  on public.business_document_followup_events (followup_id, created_at desc);

alter table public.business_document_followups enable row level security;
alter table public.business_document_followup_events enable row level security;
revoke all on table public.business_document_followups, public.business_document_followup_events from public, anon, authenticated;
grant select, insert, update on table public.business_document_followups to service_role;
grant select, insert on table public.business_document_followup_events to service_role;

create or replace function public.audit_business_document_followup()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  event_kind text;
  event_note text;
begin
  new.updated_at := timezone('utc', now());

  if tg_op = 'INSERT' then
    event_kind := 'SCHEDULED';
    event_note := new.note;
  elsif old.status is distinct from new.status then
    event_kind := new.status;
    event_note := new.resolution_note;
  else
    return new;
  end if;

  insert into public.business_document_followup_events (followup_id, event_type, note, actor_id)
  values (
    new.id,
    event_kind,
    event_note,
    case when tg_op = 'INSERT' then new.created_by else new.resolved_by end
  );
  return new;
end;
$$;

drop trigger if exists business_document_followups_audit on public.business_document_followups;
create trigger business_document_followups_audit
before insert or update on public.business_document_followups
for each row execute function public.audit_business_document_followup();
