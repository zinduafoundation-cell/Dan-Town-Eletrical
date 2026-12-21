create table if not exists public.business_quotation_sequences (
  sequence_key text primary key check (sequence_key = 'DBC-QT'),
  last_number bigint not null check (last_number >= 0),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.business_quotation_sequences enable row level security;
revoke all on table public.business_quotation_sequences from public, anon, authenticated;
grant select, insert, update on table public.business_quotation_sequences to service_role;

insert into public.business_quotation_sequences (sequence_key, last_number)
select
  'DBC-QT',
  coalesce(max((regexp_match(document_number, '^DBC-QT-([0-9]+)$'))[1]::bigint), 0)
from public.business_documents
where document_number ~ '^DBC-QT-[0-9]{1,18}$'
on conflict (sequence_key) do nothing;

create or replace function public.assign_business_quotation_number()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  next_number bigint;
begin
  if new.document_type <> 'QUOTATION' then
    return new;
  end if;

  insert into public.business_quotation_sequences (sequence_key, last_number)
  values ('DBC-QT', 1)
  on conflict (sequence_key)
  do update set
    last_number = public.business_quotation_sequences.last_number + 1,
    updated_at = timezone('utc', now())
  returning last_number into next_number;

  new.document_number := 'DBC-QT-' || lpad(next_number::text, greatest(5, length(next_number::text)), '0');
  return new;
end;
$$;

revoke all on function public.assign_business_quotation_number() from public, anon, authenticated;
grant execute on function public.assign_business_quotation_number() to service_role;

drop trigger if exists zz_business_documents_assign_business_quotation_number on public.business_documents;
create trigger zz_business_documents_assign_business_quotation_number
before insert on public.business_documents
for each row execute function public.assign_business_quotation_number();
