insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'promotions.read',
  'promotions.create',
  'promotions.update'
)
where r.code in (
  'CEO',
  'ADMIN',
  'SALES_MANAGER',
  'STORE_MANAGER',
  'INVENTORY_MANAGER',
  'ACCOUNTANT',
  'PROCUREMENT',
  'SALES_AGENT',
  'CASHIER',
  'WAREHOUSE',
  'DELIVERY'
)
on conflict do nothing;
