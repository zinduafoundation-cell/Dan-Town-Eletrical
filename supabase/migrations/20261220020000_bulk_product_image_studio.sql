create table if not exists public.product_image_jobs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  status text not null default 'QUEUED' check (status in ('QUEUED','DISCOVERING','PENDING_APPROVAL','APPROVED','REJECTED','UPLOADING','COMPLETED','FAILED','PAUSED')),
  source text,
  source_url text,
  storage_path text,
  candidate_url text,
  thumbnail_url text,
  alt_text text,
  match_confidence numeric(5,2) check (match_confidence between 0 and 100),
  duplicate_of uuid references public.product_images(id) on delete set null,
  content_hash text,
  attempted_count integer not null default 0 check (attempted_count >= 0),
  error_summary text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists product_image_jobs_active_candidate_idx
  on public.product_image_jobs(product_id, candidate_url)
  where candidate_url is not null;
create index if not exists product_image_jobs_queue_idx
  on public.product_image_jobs(status, updated_at asc);
create index if not exists product_image_jobs_product_idx
  on public.product_image_jobs(product_id, status);

alter table public.product_image_jobs enable row level security;
revoke all on table public.product_image_jobs from public, anon, authenticated;
grant all on table public.product_image_jobs to service_role;

drop trigger if exists product_image_jobs_updated_at on public.product_image_jobs;
create trigger product_image_jobs_updated_at before update on public.product_image_jobs
for each row execute function public.set_updated_at();

create table if not exists public.product_image_batch_runs (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('missing','one_image','all_products')),
  status text not null default 'RUNNING' check (status in ('RUNNING','PAUSED','COMPLETED','FAILED','CANCELLED')),
  batch_size integer not null default 25 check (batch_size between 1 and 100),
  total_products integer not null default 0 check (total_products >= 0),
  processed_products integer not null default 0 check (processed_products >= 0),
  approved_products integer not null default 0 check (approved_products >= 0),
  rejected_products integer not null default 0 check (rejected_products >= 0),
  failed_products integer not null default 0 check (failed_products >= 0),
  actor_user_id uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.product_image_jobs add column if not exists batch_id uuid references public.product_image_batch_runs(id) on delete set null;
create index if not exists product_image_jobs_batch_idx on public.product_image_jobs(batch_id,status);

alter table public.product_image_batch_runs enable row level security;
revoke all on table public.product_image_batch_runs from public, anon, authenticated;
grant all on table public.product_image_batch_runs to service_role;

drop trigger if exists product_image_batch_runs_updated_at on public.product_image_batch_runs;
create trigger product_image_batch_runs_updated_at before update on public.product_image_batch_runs
for each row execute function public.set_updated_at();

create or replace function public.enqueue_missing_product_images(p_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.product_image_jobs (product_id,status)
  select p.id,'QUEUED'
  from public.products p
  where p.is_active
    and p.status='ACTIVE'
    and not exists (
      select 1 from public.product_images pi
      where pi.product_id=p.id
    )
    and not exists (
      select 1 from public.product_image_jobs j
      where j.product_id=p.id
        and j.status not in ('REJECTED','FAILED','COMPLETED')
    )
  order by p.updated_at desc
  limit greatest(1, least(coalesce(p_limit,100),100))
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.enqueue_missing_product_images(integer) from public, anon, authenticated;
grant execute on function public.enqueue_missing_product_images(integer) to service_role;

create or replace function public.queue_missing_product_image()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.product_image_jobs (product_id,status)
  select new.id,'QUEUED'
  where not exists (
    select 1 from public.product_images pi
    where pi.product_id=new.id
  )
    and not exists (
      select 1 from public.product_image_jobs j
      where j.product_id=new.id
        and j.status not in ('REJECTED','COMPLETED','FAILED')
    )
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function public.queue_missing_product_image() from public, anon, authenticated;
grant execute on function public.queue_missing_product_image() to service_role;

drop trigger if exists product_missing_image_queue on public.products;
create trigger product_missing_image_queue after insert or update of is_active,status on public.products
for each row
when (new.is_active = true and new.status = 'ACTIVE')
execute function public.queue_missing_product_image();

notify pgrst, 'reload schema';
