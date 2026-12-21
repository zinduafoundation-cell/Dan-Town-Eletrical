create or replace function public.prevent_customer_self_privileged_updates()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is not null
    and auth.uid() = old.user_id
    and (
      new.id is distinct from old.id
      or new.created_at is distinct from old.created_at
      or new.customer_type is distinct from old.customer_type
      or new.tax_number is distinct from old.tax_number
      or new.notes is distinct from old.notes
      or new.credit_limit is distinct from old.credit_limit
      or new.customer_group_id is distinct from old.customer_group_id
      or new.status is distinct from old.status
    )
  then
    raise exception 'Customers cannot update staff-controlled account fields.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_customer_self_privileged_updates on public.customers;
create trigger prevent_customer_self_privileged_updates
  before update on public.customers
  for each row
  execute function public.prevent_customer_self_privileged_updates();
