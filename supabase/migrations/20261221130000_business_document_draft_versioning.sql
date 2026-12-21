alter table public.business_documents
  add column version integer not null default 1 check (version >= 1);

create or replace function public.update_business_document_draft_versioned(
  target_document_id uuid,
  document_data jsonb,
  actor_user_id uuid,
  expected_version integer
)
returns public.business_documents
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  document_row public.business_documents;
begin
  if expected_version is null or expected_version < 1 then
    raise exception 'A valid document version is required';
  end if;

  select * into document_row
  from public.business_documents
  where id = target_document_id
  for update;
  if not found then raise exception 'Business document not found'; end if;

  if document_row.version <> expected_version then
    raise exception 'This draft was changed by another user. Reload the latest version before saving.';
  end if;

  perform public.update_business_document_draft(
    target_document_id,
    document_data,
    actor_user_id
  );

  update public.business_documents
  set version = version + 1
  where id = target_document_id
  returning * into document_row;

  return document_row;
end;
$$;

revoke all on function public.update_business_document_draft_versioned(uuid, jsonb, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.update_business_document_draft_versioned(uuid, jsonb, uuid, integer)
  to service_role;
