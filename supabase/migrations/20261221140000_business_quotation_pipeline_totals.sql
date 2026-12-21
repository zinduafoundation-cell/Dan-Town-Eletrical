create or replace function public.get_business_quotation_pipeline_totals()
returns table (
  document_status text,
  quotation_count bigint,
  quotation_total numeric
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select
    documents.document_status,
    count(*) as quotation_count,
    coalesce(sum(documents.total), 0)::numeric(14, 2) as quotation_total
  from public.business_documents as documents
  where documents.document_type = 'QUOTATION'
  group by documents.document_status;
$$;

revoke all on function public.get_business_quotation_pipeline_totals()
  from public, anon, authenticated;
grant execute on function public.get_business_quotation_pipeline_totals()
  to service_role;
