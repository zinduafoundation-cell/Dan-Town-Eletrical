create or replace function public.respond_to_customer_quotation(
  target_quotation_id uuid,
  actor_user_id uuid,
  target_status public.quotation_status
)
returns public.quotation_status
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  quotation_row public.quotations;
  item_snapshot jsonb;
  next_version integer;
begin
  if actor_user_id is null or target_status not in (
    'ACCEPTED'::public.quotation_status,
    'REJECTED'::public.quotation_status
  ) then
    raise exception 'Quotation response is invalid' using errcode = '22023';
  end if;

  select quotation.* into quotation_row
  from public.quotations as quotation
  join public.customers as customer on customer.id = quotation.customer_id
  where quotation.id = target_quotation_id
    and customer.user_id = actor_user_id
  for update of quotation;

  if not found then
    raise exception 'Quotation not found or not accessible' using errcode = 'P0002';
  end if;

  if quotation_row.status = target_status then
    return quotation_row.status;
  end if;

  if quotation_row.status not in (
    'SENT'::public.quotation_status,
    'VIEWED'::public.quotation_status
  ) then
    raise exception 'Quotation is not awaiting a response' using errcode = '55000';
  end if;

  if quotation_row.valid_until is not null
    and quotation_row.valid_until < (now() at time zone 'Africa/Nairobi')::date then
    raise exception 'Quotation has expired' using errcode = '22023';
  end if;

  select coalesce(
    jsonb_agg(to_jsonb(item) order by item.id),
    '[]'::jsonb
  ) into item_snapshot
  from public.quotation_items as item
  where item.quotation_id = quotation_row.id;

  select coalesce(max(version.version_number), 0) + 1
  into next_version
  from public.quotation_versions as version
  where version.quotation_id = quotation_row.id;

  insert into public.quotation_versions (
    quotation_id,
    version_number,
    snapshot,
    created_by
  ) values (
    quotation_row.id,
    next_version,
    jsonb_build_object(
      'quotation', to_jsonb(quotation_row),
      'items', item_snapshot,
      'customer_response', target_status::text
    ),
    actor_user_id
  );

  update public.quotations
  set status = target_status
  where id = quotation_row.id;

  return target_status;
end;
$$;

revoke all on function public.respond_to_customer_quotation(uuid, uuid, public.quotation_status)
  from public, anon, authenticated;
grant execute on function public.respond_to_customer_quotation(uuid, uuid, public.quotation_status)
  to service_role;
