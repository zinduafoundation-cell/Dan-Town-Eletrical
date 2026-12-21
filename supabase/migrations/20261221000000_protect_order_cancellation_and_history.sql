-- Retain financial order history and protect cancellation transitions.
create or replace function public.release_online_order(
  order_id uuid,
  release_reason text default 'Order cancelled'
)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  target_order public.orders;
  item record;
begin
  select * into target_order
  from public.orders o
  where o.id = order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if target_order.sales_channel <> 'ONLINE' then
    raise exception 'Only online orders can release reservations';
  end if;
  if target_order.order_status = 'CANCELLED' then
    return target_order;
  end if;
  if target_order.order_status not in ('PENDING', 'PAYMENT_PENDING', 'FAILED')
    or target_order.payment_status in ('SUCCESS', 'REFUNDED', 'PARTIALLY_REFUNDED')
    or exists (
      select 1
      from public.payments p
      left join public.payment_transactions pt on pt.payment_id = p.id
      where p.order_id = target_order.id
        and (
          p.status in ('SUCCESS', 'PROCESSING')
          or pt.status in ('SUCCESS', 'PENDING', 'PROCESSING')
          or (p.status = 'PENDING' and pt.id is null)
        )
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'ORDER_CANNOT_BE_CANCELLED';
  end if;

  for item in
    select oi.product_id, oi.quantity
    from public.order_items oi
    where oi.order_id = target_order.id
      and oi.product_id is not null
  loop
    update public.inventory
      set reserved_quantity = greatest(0, reserved_quantity - item.quantity)
      where id = (
        select i.id
        from public.inventory i
        where i.product_id = item.product_id
        order by i.quantity desc
        limit 1
      );
  end loop;

  update public.orders
    set order_status = 'CANCELLED',
      payment_status = 'CANCELLED',
      notes = coalesce(notes, '') || E'\n' || release_reason
    where id = target_order.id
    returning * into target_order;

  insert into public.audit_logs (user_id, action, resource_type, resource_id, new_data)
    values (
      target_order.created_by, 'ONLINE_ORDER_CANCELLED', 'order', target_order.id,
      jsonb_build_object('reason', release_reason)
    );
  return target_order;
end;
$$;

revoke all on function public.release_online_order(uuid, text) from public;
grant execute on function public.release_online_order(uuid, text) to service_role;

create or replace function public.prevent_order_history_deletion()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception using
    errcode = 'P0001',
    message = 'ORDER_HISTORY_RETAINED';
end;
$$;

drop trigger if exists archive_order_before_delete on public.orders;
create trigger prevent_order_history_deletion
before delete on public.orders
for each row execute function public.prevent_order_history_deletion();

revoke all on function public.prevent_order_history_deletion() from public, anon, authenticated, service_role;

create or replace function public.archive_and_delete_order(
  p_order_id uuid,
  p_actor_user_id uuid,
  p_action text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception using
    errcode = 'P0001',
    message = 'ORDER_HISTORY_RETAINED';
end;
$$;

revoke all on function public.archive_and_delete_order(uuid, uuid, text, jsonb) from public, anon, authenticated, service_role;
