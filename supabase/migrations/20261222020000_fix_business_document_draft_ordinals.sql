create or replace function public.update_business_document_draft(
  target_document_id uuid,
  document_data jsonb,
  actor_user_id uuid
)
returns public.business_documents
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  document_row public.business_documents;
  line_rows jsonb;
  subtotal_amount numeric(12, 2);
  discount_amount numeric(12, 2);
  tax_amount numeric(12, 2);
  total_amount numeric(12, 2);
begin
  if document_data is null or jsonb_typeof(document_data) <> 'object' then
    raise exception 'Document details are invalid';
  end if;

  select * into document_row
  from public.business_documents
  where id = target_document_id
  for update;
  if not found then raise exception 'Business document not found'; end if;
  if document_row.document_status <> 'DRAFT' then
    raise exception 'Only draft business documents can be edited';
  end if;

  if jsonb_typeof(document_data->'lineItems') is distinct from 'array' then
    raise exception 'Document line items are invalid';
  end if;
  if jsonb_array_length(document_data->'lineItems') > 100 then
    raise exception 'Document line items are invalid';
  end if;
  if jsonb_array_length(document_data->'lineItems') > 0 and exists (
    select 1
    from jsonb_array_elements(document_data->'lineItems') as raw(value)
    cross join lateral jsonb_to_record(raw.value)
      as item(name text, sku text, quantity numeric, "unitPrice" numeric, "productId" uuid)
    where item.name is null or length(btrim(item.name)) not between 1 and 160
      or item.quantity is null or item.quantity <= 0 or item.quantity > 100000
      or item."unitPrice" is null or item."unitPrice" < 0 or item."unitPrice" > 100000000
  ) then
    raise exception 'Document line items are invalid';
  end if;

  select
    coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'name', item.name,
      'sku', item.sku,
      'product_id', item."productId",
      'quantity', item.quantity,
      'unit_price', item."unitPrice",
      'total', round(item.quantity * item."unitPrice", 2)
    )) order by raw.ordinality), '[]'::jsonb),
    coalesce(round(sum(round(item.quantity * item."unitPrice", 2)), 2), 0)
  into line_rows, subtotal_amount
  from jsonb_array_elements(document_data->'lineItems') with ordinality as raw(value, ordinality)
  cross join lateral jsonb_to_record(raw.value)
    as item(name text, sku text, quantity numeric, "unitPrice" numeric, "productId" uuid);

  discount_amount := coalesce((document_data->>'discount')::numeric, 0);
  tax_amount := coalesce((document_data->>'tax')::numeric, 0);
  if discount_amount < 0 or tax_amount < 0 or discount_amount > subtotal_amount
     or discount_amount > 100000000 or tax_amount > 100000000 then
    raise exception 'Document amounts are invalid';
  end if;
  total_amount := round(subtotal_amount - discount_amount + tax_amount, 2);
  if total_amount < 0 or total_amount > 999999999.99 then
    raise exception 'Document total is above the supported limit';
  end if;

  update public.business_documents
  set document_title = nullif(document_data->>'documentTitle', ''),
      counterparty_type = document_data->>'counterpartyType',
      customer_name = nullif(document_data->>'customerName', ''),
      customer_contact = nullif(document_data->>'customerContact', ''),
      tax_pin = nullif(document_data->>'taxPin', ''),
      due_date = nullif(document_data->>'dueDate', '')::date,
      payment_method = nullif(document_data->>'paymentMethod', ''),
      payment_terms = nullif(document_data->>'paymentTerms', ''),
      line_items = line_rows,
      subtotal = subtotal_amount,
      discount = discount_amount,
      tax = tax_amount,
      total = total_amount,
      notes = coalesce(document_data->>'notes', ''),
      terms_and_conditions = coalesce(document_data->>'termsAndConditions', ''),
      prepared_by = nullif(document_data->>'preparedBy', ''),
      checked_by = nullif(document_data->>'checkedBy', ''),
      approved_by = nullif(document_data->>'approvedBy', ''),
      updated_by = actor_user_id
  where id = target_document_id
  returning * into document_row;

  return document_row;
end;
$$;

revoke all on function public.update_business_document_draft(uuid, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.update_business_document_draft(uuid, jsonb, uuid)
  to service_role;
