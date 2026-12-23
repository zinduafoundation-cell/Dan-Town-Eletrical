alter table public.products
  add column if not exists minimum_selling_price numeric(12,2);

alter table public.orders
  add column if not exists sale_mode text not null default 'PAID',
  add column if not exists balance_amount numeric(12,2) not null default 0 check (balance_amount >= 0),
  add column if not exists due_date date;

alter table public.order_items
  add column if not exists cost_price_snapshot numeric(12,2);

alter table public.payments
  add column if not exists reference text,
  add column if not exists staff_id uuid references auth.users(id) on delete set null,
  add column if not exists confirmed_by uuid references auth.users(id) on delete set null,
  add column if not exists confirmed_at timestamptz,
  add column if not exists manually_confirmed boolean not null default false;

create table if not exists public.pos_price_change_approvals (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  requested_price numeric(12,2) not null check (requested_price >= 0),
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  requested_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  approved_at timestamptz
);

alter table public.pos_price_change_approvals enable row level security;
revoke all on table public.pos_price_change_approvals from public, anon, authenticated;
grant select, insert, update on table public.pos_price_change_approvals to service_role;

create or replace function public.complete_pos_sale_custom(
  sale_order_number text,
  sale_customer_id uuid,
  sale_staff_user_id uuid,
  sale_staff_name text,
  sale_staff_role text,
  sale_items jsonb,
  sale_payment_method public.payment_method,
  sale_payment_reference text default null,
  sale_payment_manually_confirmed boolean default false,
  sale_mode text default 'PAID',
  sale_due_date date default null,
  sale_deposit_amount numeric default 0
)
returns public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  new_order public.orders;
  sale_item record;
  product_row public.products;
  inventory_row public.inventory;
  customer_row public.customers;
  requested_quantity integer;
  requested_unit_price numeric;
  requested_discount numeric;
  approval_id uuid;
  minimum_price numeric;
  calculated_subtotal numeric := 0;
  calculated_vat numeric := 0;
  calculated_discount numeric := 0;
  verified_total numeric;
  remaining_balance numeric := 0;
  outstanding_balance numeric := 0;
  line_vat numeric;
  line_total numeric;
  previous_quantity integer;
  new_quantity integer;
begin
  if coalesce(nullif(btrim(sale_order_number), ''), '') = '' then
    raise exception 'A sale order number is required';
  end if;
  if jsonb_typeof(sale_items) <> 'array' or jsonb_array_length(sale_items) = 0 then
    raise exception 'A sale must contain at least one item';
  end if;
  if sale_mode is null or sale_mode not in ('PAID', 'CREDIT', 'DEPOSIT') then
    raise exception 'The POS sale mode is invalid';
  end if;
  if sale_mode = 'CREDIT' and (sale_customer_id is null or sale_due_date is null or sale_due_date < current_date) then
    raise exception 'Credit sales require an active customer and a valid due date';
  end if;
  if sale_mode = 'DEPOSIT' and sale_customer_id is null then
    raise exception 'Deposit sales require a named customer';
  end if;

  for sale_item in
    select
      (entry.value ->> 'product_id')::uuid as product_id,
      sum((entry.value ->> 'quantity')::integer)::integer as quantity,
      max(coalesce((entry.value ->> 'unit_price')::numeric, -1)) as unit_price,
      sum(coalesce((entry.value ->> 'discount')::numeric, 0)) as discount,
      max(nullif(entry.value ->> 'approval_id', '')::uuid) as approval_id
    from jsonb_array_elements(sale_items) as entry(value)
    group by (entry.value ->> 'product_id')::uuid
  loop
    requested_quantity := sale_item.quantity;
    requested_unit_price := sale_item.unit_price;
    requested_discount := greatest(0, sale_item.discount);
    approval_id := sale_item.approval_id;
    if requested_quantity < 1 then
      raise exception 'Quantity must be positive';
    end if;
    if requested_unit_price is null or requested_unit_price < 0 or round(requested_unit_price, 2) <> requested_unit_price then
      raise exception 'A sale line needs a valid unit price';
    end if;

    select * into product_row
    from public.products
    where id = sale_item.product_id and is_active = true and status = 'ACTIVE';
    if not found then
      raise exception 'A selected product is unavailable';
    end if;

    minimum_price := coalesce(product_row.minimum_selling_price, 0);
    if requested_unit_price < minimum_price then
      if approval_id is null then
        raise exception 'A manager approval is required below the minimum price for %', product_row.name;
      end if;
      if not exists (
        select 1
        from public.pos_price_change_approvals as price_approval
        where price_approval.id = approval_id
          and price_approval.product_id = product_row.id
          and price_approval.requested_price = requested_unit_price
          and price_approval.status = 'APPROVED'
      ) then
        raise exception 'The below-minimum price approval is missing or invalid';
      end if;
    end if;

    select * into inventory_row
    from public.inventory
    where product_id = product_row.id
    order by quantity desc, id
    limit 1
    for update;
    if not found or inventory_row.quantity - inventory_row.reserved_quantity < requested_quantity then
      raise exception 'Insufficient stock for %', product_row.name;
    end if;

    line_total := round(requested_unit_price * requested_quantity - requested_discount, 2);
    if line_total < 0 then
      raise exception 'A sale line discount cannot exceed its line value';
    end if;
    line_vat := round(line_total * product_row.vat_rate / 100, 2);
    calculated_subtotal := calculated_subtotal + line_total;
    calculated_vat := calculated_vat + line_vat;
    calculated_discount := calculated_discount + requested_discount;
  end loop;

  verified_total := round(calculated_subtotal + calculated_vat, 2);
  if sale_mode = 'CREDIT' then
    remaining_balance := verified_total;
  elsif sale_mode = 'DEPOSIT' then
    if sale_deposit_amount is null
      or sale_deposit_amount <= 0
      or round(sale_deposit_amount, 2) <> sale_deposit_amount
      or sale_deposit_amount >= verified_total
    then
      raise exception 'The deposit must be positive, use cents, and be less than the verified sale total';
    end if;
    remaining_balance := verified_total - sale_deposit_amount;
  end if;

  if sale_mode in ('CREDIT', 'DEPOSIT') then
    select * into customer_row
    from public.customers
    where id = sale_customer_id and status = 'ACTIVE'
    for update;
    if not found then
      raise exception 'An active customer is required for credit and deposit sales';
    end if;

    select coalesce(sum(existing_order.balance_amount), 0)
    into outstanding_balance
    from public.orders as existing_order
    where existing_order.customer_id = sale_customer_id
      and existing_order.sale_mode in ('CREDIT', 'DEPOSIT')
      and existing_order.balance_amount > 0
      and existing_order.order_status not in ('CANCELLED', 'FAILED', 'REFUNDED');

    if outstanding_balance + remaining_balance > customer_row.credit_limit then
      raise exception 'This sale exceeds the customer credit limit after outstanding balances';
    end if;
  end if;

  insert into public.orders (
    order_number, customer_id, subtotal, discount, vat, delivery_fee, total,
    payment_status, order_status, created_by, sales_channel, processed_by_user_id,
    processed_by_staff_name, processed_by_staff_role, sale_mode, balance_amount, due_date
  ) values (
    sale_order_number, sale_customer_id, calculated_subtotal,
    calculated_discount,
    calculated_vat, 0, calculated_subtotal + calculated_vat,
    case when sale_mode in ('CREDIT', 'DEPOSIT') then 'PENDING'::public.payment_status else 'SUCCESS'::public.payment_status end,
    case when sale_mode in ('CREDIT', 'DEPOSIT') then 'PENDING'::public.order_status else 'PAID'::public.order_status end,
    sale_staff_user_id, 'POS', sale_staff_user_id, sale_staff_name, sale_staff_role,
    sale_mode, remaining_balance, sale_due_date
  ) returning * into new_order;

  for sale_item in
    select
      (entry.value ->> 'product_id')::uuid as product_id,
      sum((entry.value ->> 'quantity')::integer)::integer as quantity,
      max((entry.value ->> 'unit_price')::numeric) as unit_price,
      sum(coalesce((entry.value ->> 'discount')::numeric,0)) as discount
    from jsonb_array_elements(sale_items) as entry(value)
    group by (entry.value ->> 'product_id')::uuid
  loop
    select * into product_row from public.products where id = sale_item.product_id;
    select * into inventory_row
    from public.inventory
    where product_id = product_row.id
    order by quantity desc, id
    for update;
    previous_quantity := inventory_row.quantity;
    update public.inventory set quantity = quantity - sale_item.quantity
    where id = inventory_row.id
    returning quantity into new_quantity;
    line_total := round(sale_item.unit_price * sale_item.quantity - sale_item.discount, 2);
    line_vat := round(line_total * product_row.vat_rate / 100, 2);
    insert into public.order_items (
      order_id, product_id, variant_id, product_name_snapshot, sku_snapshot,
      unit_price, quantity, discount, vat, line_total, cost_price_snapshot
    ) values (
      new_order.id, product_row.id, null, product_row.name, product_row.sku,
      sale_item.unit_price, sale_item.quantity, sale_item.discount,
      line_vat, line_total, case when product_row.cost_price > 0 then product_row.cost_price else null end
    );
    insert into public.inventory_movements (
      product_id, variant_id, warehouse_id, quantity, movement_type,
      reference_type, reference_id, previous_quantity, new_quantity, created_by
    ) values (
      product_row.id, inventory_row.variant_id, inventory_row.warehouse_id,
      -sale_item.quantity, 'SALE', 'POS_ORDER', new_order.id,
      previous_quantity, new_quantity, sale_staff_user_id
    );
  end loop;

  if sale_mode <> 'CREDIT' then
    insert into public.payments (
      order_id, method, status, amount, currency, provider,
      reference, staff_id, confirmed_by, confirmed_at, manually_confirmed
    ) values (
      new_order.id, sale_payment_method,
      'SUCCESS',
      case when sale_mode = 'DEPOSIT' then new_order.total - new_order.balance_amount else new_order.total end,
      'KES', 'DANTOWN_POS',
      nullif(btrim(sale_payment_reference), ''),
      sale_staff_user_id, sale_staff_user_id,
      timezone('utc', now()), sale_payment_manually_confirmed
    );
  end if;

  insert into public.audit_logs (user_id, action, resource_type, resource_id, new_data)
  values (
    sale_staff_user_id, 'SALE_COMPLETED', 'order', new_order.id,
    jsonb_build_object(
      'order_number', new_order.order_number,
      'sales_channel', 'POS',
      'total', new_order.total,
      'sale_mode', sale_mode,
      'payment_method', sale_payment_method,
      'payment_reference', nullif(btrim(sale_payment_reference),'')
    )
  );

  return new_order;
end;
$$;

revoke all on function public.complete_pos_sale_custom(text, uuid, uuid, text, text, jsonb, public.payment_method, text, boolean, text, date, numeric)
  from public, anon, authenticated;
grant execute on function public.complete_pos_sale_custom(text, uuid, uuid, text, text, jsonb, public.payment_method, text, boolean, text, date, numeric)
  to service_role;

create or replace function public.complete_pos_cash_sale_custom(
  sale_order_number text,
  sale_customer_id uuid,
  sale_staff_user_id uuid,
  sale_staff_name text,
  sale_staff_role text,
  sale_items jsonb,
  sale_cash_received numeric,
  sale_payment_reference text default null
)
returns public.orders
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  completed_order public.orders;
  active_session public.pos_sessions;
  pos_transaction_id uuid;
  active_session_count integer;
begin
  if sale_cash_received is null or sale_cash_received < 0 then
    raise exception 'Cash received must be zero or more';
  end if;
  if sale_cash_received <> round(sale_cash_received, 2) then
    raise exception 'Cash received must use no more than two decimal places';
  end if;
  if sale_staff_user_id is null then
    raise exception 'An authenticated staff member is required for a cash sale';
  end if;

  select count(*) into active_session_count
  from public.pos_sessions
  where employee_id = sale_staff_user_id and status = 'OPEN';
  if active_session_count <> 1 then
    raise exception 'Exactly one open cash session is required before recording a cash sale';
  end if;

  select * into active_session
  from public.pos_sessions
  where employee_id = sale_staff_user_id and status = 'OPEN'
  order by opened_at desc
  limit 1
  for update;

  completed_order := public.complete_pos_sale_custom(
    sale_order_number,
    sale_customer_id,
    sale_staff_user_id,
    sale_staff_name,
    sale_staff_role,
    sale_items,
    'CASH'::public.payment_method,
    sale_payment_reference,
    true,
    'PAID',
    null,
    0
  );

  if sale_cash_received < completed_order.total then
    raise exception 'Cash received is less than the verified sale total';
  end if;

  insert into public.pos_transactions (session_id, order_id, subtotal, total, created_by)
  values (active_session.id, completed_order.id, completed_order.subtotal, completed_order.total, sale_staff_user_id)
  returning id into pos_transaction_id;

  insert into public.pos_transaction_items (
    transaction_id, product_id, variant_id, product_name_snapshot, sku_snapshot,
    quantity, unit_price, line_total
  )
  select
    pos_transaction_id, product_id, variant_id, product_name_snapshot, coalesce(sku_snapshot, ''),
    quantity, unit_price, line_total
  from public.order_items
  where order_id = completed_order.id;

  insert into public.cash_movements (session_id, movement_type, amount, reason, created_by)
  values (
    active_session.id,
    'SALE',
    completed_order.total,
    'Cash sale ' || completed_order.order_number,
    sale_staff_user_id
  );

  insert into public.audit_logs (user_id, action, resource_type, resource_id, new_data)
  values (
    sale_staff_user_id,
    'POS_CASH_COLLECTION_RECORDED',
    'order',
    completed_order.id,
    jsonb_build_object(
      'order_number', completed_order.order_number,
      'session_id', active_session.id,
      'cash_received', sale_cash_received,
      'sale_total', completed_order.total,
      'change_given', sale_cash_received - completed_order.total
    )
  );

  return completed_order;
end;
$$;

revoke all on function public.complete_pos_cash_sale_custom(text, uuid, uuid, text, text, jsonb, numeric, text)
  from public, anon, authenticated;
grant execute on function public.complete_pos_cash_sale_custom(text, uuid, uuid, text, text, jsonb, numeric, text)
  to service_role;

create or replace function public.complete_pos_sale_custom_split(
  sale_order_number text,
  sale_customer_id uuid,
  sale_staff_user_id uuid,
  sale_staff_name text,
  sale_staff_role text,
  sale_items jsonb,
  sale_split_payments jsonb
)
returns public.orders
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  completed_order public.orders;
  first_method public.payment_method;
  first_amount numeric;
  second_method public.payment_method;
  second_amount numeric;
  split_total numeric := 0;
  payment jsonb;
  first_payment_id uuid;
begin
  if jsonb_typeof(sale_split_payments) <> 'array' or jsonb_array_length(sale_split_payments) <> 2 then
    raise exception 'Split sale requires exactly two payment methods';
  end if;

  for payment in select * from jsonb_array_elements(sale_split_payments)
  loop
    if coalesce((payment ->> 'amount')::numeric, 0) <= 0 then
      raise exception 'Split payment amounts must be positive';
    end if;
    split_total := split_total + (payment ->> 'amount')::numeric;
  end loop;

  first_method := (sale_split_payments -> 0 ->> 'method')::public.payment_method;
  first_amount := (sale_split_payments -> 0 ->> 'amount')::numeric;
  second_method := (sale_split_payments -> 1 ->> 'method')::public.payment_method;
  second_amount := (sale_split_payments -> 1 ->> 'amount')::numeric;
  if first_method = second_method then
    raise exception 'Split payment methods must be different';
  end if;

  completed_order := public.complete_pos_sale_custom(
    sale_order_number,
    sale_customer_id,
    sale_staff_user_id,
    sale_staff_name,
    sale_staff_role,
    sale_items,
    first_method,
    null,
    true,
    'PAID',
    null,
    0
  );

  if round(split_total, 2) <> round(completed_order.total, 2) then
    raise exception 'Split payments must equal the verified sale total';
  end if;

  select id into first_payment_id
  from public.payments
  where order_id = completed_order.id
  order by created_at desc, id desc
  limit 1;

  update public.payments
  set method = first_method,
      amount = first_amount,
      staff_id = sale_staff_user_id,
      confirmed_by = sale_staff_user_id,
      confirmed_at = timezone('utc', now()),
      manually_confirmed = true
  where id = first_payment_id;

  insert into public.payments (
    order_id, method, status, amount, currency, provider,
    staff_id, confirmed_by, confirmed_at, manually_confirmed
  ) values (
    completed_order.id, second_method, 'SUCCESS', second_amount, 'KES', 'DANTOWN_POS_SPLIT',
    sale_staff_user_id, sale_staff_user_id, timezone('utc', now()), true
  );

  return completed_order;
end;
$$;

revoke all on function public.complete_pos_sale_custom_split(text, uuid, uuid, text, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.complete_pos_sale_custom_split(text, uuid, uuid, text, text, jsonb, jsonb)
  to service_role;
