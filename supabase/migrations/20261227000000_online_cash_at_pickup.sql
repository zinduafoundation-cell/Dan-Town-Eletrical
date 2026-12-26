create or replace function public.prepare_online_cash_payment(target_order_id uuid)
returns public.payments
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  target_order public.orders;
  target_payment public.payments;
begin
  select * into target_order
  from public.orders o
  where o.id = target_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if target_order.sales_channel <> 'ONLINE' then raise exception 'Order is not an online order'; end if;
  if target_order.shipping_address is not null then
    raise exception 'Cash payment is currently available for pickup orders only';
  end if;
  if target_order.payment_status <> 'PENDING'
    or target_order.order_status not in ('PENDING', 'PAYMENT_PENDING') then
    raise exception 'Order is not awaiting payment';
  end if;
  if exists (
    select 1
    from public.payments p
    where p.order_id = target_order.id
      and p.provider is distinct from 'DANTOWN_CASH'
      and (
        p.status in ('SUCCESS', 'PROCESSING')
        or exists (
          select 1
          from public.payment_transactions pt
          where pt.payment_id = p.id
            and pt.status in ('SUCCESS', 'PENDING', 'PROCESSING')
        )
        or (
          p.status = 'PENDING'
          and not exists (
            select 1
            from public.payment_transactions pt
            where pt.payment_id = p.id
          )
        )
      )
  ) then
    raise exception 'Another payment attempt is still active';
  end if;

  select * into target_payment
  from public.payments p
  where p.order_id = target_order.id
    and p.provider = 'DANTOWN_CASH'
    and p.method = 'PAY_ON_PICKUP'
    and p.status = 'PENDING'
  order by p.created_at desc
  limit 1
  for update;
  if not found then
    insert into public.payments (order_id, method, status, amount, currency, provider)
    values (target_order.id, 'PAY_ON_PICKUP', 'PENDING', target_order.total, 'KES', 'DANTOWN_CASH')
    returning * into target_payment;
  end if;

  return target_payment;
end;
$$;

revoke all on function public.prepare_online_cash_payment(uuid) from public, anon, authenticated;
grant execute on function public.prepare_online_cash_payment(uuid) to service_role;

create or replace function public.prepare_online_pesapal_payment(target_order_id uuid)
returns public.payments
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  target_order public.orders;
  target_payment public.payments;
begin
  select * into target_order
  from public.orders o
  where o.id = target_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if target_order.sales_channel <> 'ONLINE' then raise exception 'Order is not an online order'; end if;
  if target_order.payment_status <> 'PENDING'
    or target_order.order_status not in ('PENDING', 'PAYMENT_PENDING') then
    raise exception 'Order is not awaiting payment';
  end if;
  if exists (
    select 1 from public.payments p
    where p.order_id = target_order.id
      and p.provider = 'DANTOWN_CASH'
      and p.status in ('PENDING', 'PROCESSING', 'SUCCESS')
  ) then
    raise exception 'Cash at pickup has already been selected';
  end if;

  select * into target_payment
  from public.payments p
  where p.order_id = target_order.id
    and p.provider = 'PESAPAL'
    and p.status = 'PENDING'
  order by p.created_at desc
  limit 1
  for update;
  if not found then
    insert into public.payments (order_id, method, status, amount, currency, provider)
    values (target_order.id, 'CARD', 'PENDING', target_order.total, 'KES', 'PESAPAL')
    returning * into target_payment;
  end if;

  return target_payment;
end;
$$;

create or replace function public.prepare_online_paystack_payment(target_order_id uuid)
returns public.payments
language plpgsql
set search_path = public
as $$
declare
  target_order public.orders;
  target_payment public.payments;
begin
  select * into target_order
  from public.orders o
  where o.id = target_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if target_order.sales_channel <> 'ONLINE' then raise exception 'Order is not an online order'; end if;
  if target_order.payment_status <> 'PENDING'
    or target_order.order_status not in ('PENDING', 'PAYMENT_PENDING') then
    raise exception 'Order is not awaiting payment';
  end if;
  if exists (
    select 1 from public.payments p
    where p.order_id = target_order.id
      and p.provider = 'DANTOWN_CASH'
      and p.status in ('PENDING', 'PROCESSING', 'SUCCESS')
  ) then
    raise exception 'Cash at pickup has already been selected';
  end if;

  select * into target_payment
  from public.payments p
  where p.order_id = target_order.id
    and p.provider = 'PAYSTACK'
    and p.status = 'PENDING'
  order by p.created_at desc
  limit 1
  for update;
  if not found then
    insert into public.payments (order_id, method, status, amount, currency, provider)
    values (target_order.id, 'CARD', 'PENDING', target_order.total, 'KES', 'PAYSTACK')
    returning * into target_payment;
  end if;

  return target_payment;
end;
$$;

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
        and p.provider is distinct from 'DANTOWN_CASH'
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

  update public.payments
    set status = 'CANCELLED'
    where order_id = target_order.id
      and provider = 'DANTOWN_CASH'
      and status = 'PENDING';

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
