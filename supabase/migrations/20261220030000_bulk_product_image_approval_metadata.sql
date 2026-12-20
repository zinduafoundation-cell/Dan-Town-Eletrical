alter table public.product_images
  add column if not exists approval_status text not null default 'approved'
    check (approval_status in ('pending','approved','rejected')),
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists content_hash text,
  add column if not exists source text,
  add column if not exists source_url text;

update public.product_images
set approval_status = 'approved',
    approved_at = coalesce(approved_at, created_at)
where approval_status is distinct from 'approved';

create index if not exists product_images_content_hash_idx
  on public.product_images(content_hash)
  where content_hash is not null;
create index if not exists product_images_approval_status_idx
  on public.product_images(product_id, approval_status);

create or replace function public.increment_product_image_batch_approved(p_batch_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.product_image_batch_runs
  set approved_products = approved_products + 1,
      processed_products = processed_products + 1,
      updated_at = timezone('utc', now())
  where id = p_batch_id;
  return found;
end;
$$;

create or replace function public.increment_product_image_batch_rejected(p_batch_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.product_image_batch_runs
  set rejected_products = rejected_products + 1,
      processed_products = processed_products + 1,
      updated_at = timezone('utc', now())
  where id = p_batch_id;
  return found;
end;
$$;

revoke all on function public.increment_product_image_batch_approved(uuid) from public, anon, authenticated;
revoke all on function public.increment_product_image_batch_rejected(uuid) from public, anon, authenticated;
grant execute on function public.increment_product_image_batch_approved(uuid) to service_role;
grant execute on function public.increment_product_image_batch_rejected(uuid) to service_role;

notify pgrst, 'reload schema';
