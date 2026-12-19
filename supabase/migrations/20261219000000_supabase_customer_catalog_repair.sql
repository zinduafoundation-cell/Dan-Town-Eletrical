create extension if not exists pgcrypto;
create extension if not exists citext;

create or replace function public.set_updated_at()
returns trigger language plpgsql
set search_path = public
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text
);

create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text
);

create table if not exists public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  primary key (role_id, permission_id)
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  assigned_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, role_id)
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  avatar_url text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  name text not null default 'Dantown customer',
  phone text,
  email citext,
  customer_type text not null default 'RETAIL',
  status text not null default 'ACTIVE',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  image_url text,
  parent_id uuid references public.categories(id) on delete set null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  logo_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku citext not null unique,
  barcode citext,
  name text not null,
  slug text not null unique,
  short_description text,
  description text,
  category_id uuid references public.categories(id) on delete set null,
  brand_id uuid references public.brands(id) on delete set null,
  cost_price numeric(12,2) not null default 0,
  retail_price numeric(12,2) not null default 0,
  contractor_price numeric(12,2),
  wholesale_price numeric(12,2),
  dealer_price numeric(12,2),
  promotional_price numeric(12,2),
  promotion_label text,
  promotion_starts_at timestamptz,
  promotion_ends_at timestamptz,
  vat_rate numeric(5,2) not null default 16,
  warranty_period integer,
  status text not null default 'ACTIVE',
  featured boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  image_url text not null,
  alt_text text,
  sort_order integer not null default 0,
  is_primary boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

alter table if exists public.categories add column if not exists is_active boolean not null default true;
alter table if exists public.brands add column if not exists is_active boolean not null default true;
alter table if exists public.products add column if not exists is_active boolean not null default true;
alter table if exists public.products add column if not exists status text not null default 'ACTIVE';
alter table if exists public.product_images add column if not exists is_primary boolean not null default false;
alter table if exists public.storefront_promotions add column if not exists mobile_image_url text;
alter table if exists public.storefront_promotions add column if not exists cta_label text not null default 'Shop now';
alter table if exists public.storefront_promotions add column if not exists show_on_homepage boolean not null default false;

alter table if exists public.customers add column if not exists user_id uuid;
alter table if exists public.customers add column if not exists name text;
alter table if exists public.customers add column if not exists phone text;
alter table if exists public.customers add column if not exists email citext;
alter table if exists public.customers add column if not exists status text;

insert into public.categories (name, slug, description, sort_order, is_active) values
('Cables & Wires','cables-wires','Reliable conductors for residential and commercial work.',1,true),
('Switches & Sockets','switches-sockets','Everyday and premium switching solutions.',2,true),
('Sockets','sockets','Safe, durable power access.',3,true),
('Circuit Protection','circuit-protection','MCBs, RCCBs and protection devices.',4,true),
('Distribution Boards','distribution','Organize and protect your circuits.',5,true),
('Lighting','lighting','Purposeful lighting for every environment.',6,true),
('Downlights','downlights','Clean recessed lighting.',7,true),
('Floodlights','floodlights','High-output outdoor lighting.',8,true),
('Conduits','conduits','Protect and route electrical cable.',9,true),
('Tools & Equipment','tools-equipment','Professional tools for electrical work.',10,true),
('Electrical Accessories','accessories','The finishing details of a good installation.',11,true),
('Solar & Power','solar-power','Practical independent power solutions.',12,true),
('Solar Panels','solar-panels','Generate reliable renewable power.',13,true),
('Solar Batteries','solar-batteries','Store energy for reliable backup.',14,true),
('Solar Inverters','solar-inverters','Convert DC power into usable AC power.',15,true),
('Smart Home','smart-home','Connected control for modern spaces.',16,true),
('Security & CCTV','security-cctv','Visibility and peace of mind.',17,true)
on conflict (slug) do update set
name = excluded.name,
description = excluded.description,
sort_order = excluded.sort_order,
is_active = true;

insert into public.roles (code, name, description)
values ('CUSTOMER', 'Customer', 'Customer account access')
on conflict (code) do update set name = excluded.name, description = excluded.description;

create or replace function public.ensure_customer_for_auth_user(p_user_id uuid, p_full_name text, p_phone text, p_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid;
  v_role_id uuid;
begin
  select id into v_customer_id
  from public.customers
  where user_id = p_user_id
  limit 1;

  if v_customer_id is null and p_email is not null then
    select id into v_customer_id
    from public.customers
    where user_id is null and lower(email::text) = lower(p_email)
    order by created_at
    limit 1;
  end if;

  if v_customer_id is null and p_phone is not null then
    select id into v_customer_id
    from public.customers
    where user_id is null and btrim(phone) = btrim(p_phone)
    order by created_at
    limit 1;
  end if;

  if v_customer_id is null then
    insert into public.customers (user_id, name, phone, email, status)
    values (
      p_user_id,
      coalesce(nullif(btrim(p_full_name), ''), split_part(coalesce(p_email, ''), '@', 1), 'Dantown customer'),
      nullif(btrim(p_phone), ''),
      nullif(p_email, '')::citext,
      'ACTIVE'
    )
    returning id into v_customer_id;
  else
    update public.customers
    set user_id = p_user_id,
        name = coalesce(nullif(btrim(p_full_name), ''), name),
        phone = coalesce(nullif(btrim(p_phone), ''), phone),
        email = coalesce(nullif(p_email, '')::citext, email),
        status = 'ACTIVE',
        updated_at = timezone('utc', now())
    where id = v_customer_id;
  end if;

  select id into v_role_id from public.roles where code = 'CUSTOMER' limit 1;
  if v_role_id is not null then
    insert into public.user_roles (user_id, role_id)
    values (p_user_id, v_role_id)
    on conflict (user_id, role_id) do nothing;
  end if;

  return v_customer_id;
end;
$$;

revoke all on function public.ensure_customer_for_auth_user(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.ensure_customer_for_auth_user(uuid, text, text, text) to service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email),
    coalesce(new.raw_user_meta_data ->> 'phone', new.phone)
  )
  on conflict (id) do update set
    full_name = coalesce(excluded.full_name, public.profiles.full_name),
    phone = coalesce(excluded.phone, public.profiles.phone),
    updated_at = timezone('utc', now());

  perform public.ensure_customer_for_auth_user(
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'phone', new.phone),
    new.email
  );
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to service_role;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

alter table if exists public.categories enable row level security;
alter table if exists public.brands enable row level security;
alter table if exists public.products enable row level security;
alter table if exists public.product_variants enable row level security;
alter table if exists public.product_images enable row level security;
alter table if exists public.product_specifications enable row level security;

revoke all on table public.categories from anon, authenticated;
revoke all on table public.brands from anon, authenticated;
revoke all on table public.products from anon, authenticated;
revoke all on table public.product_images from anon, authenticated;

grant select on table public.categories, public.brands, public.products, public.product_images to anon, authenticated;

drop policy if exists "active categories are public" on public.categories;
create policy "active categories are public" on public.categories
for select using (is_active);

drop policy if exists "active brands are public" on public.brands;
create policy "active brands are public" on public.brands
for select using (is_active);

drop policy if exists "active products are public" on public.products;
create policy "active products are public" on public.products
for select using (is_active and status = 'ACTIVE');

drop policy if exists "active product images are public" on public.product_images;
create policy "active product images are public" on public.product_images
for select using (exists (
  select 1 from public.products p
  where p.id = public.product_images.product_id
    and p.is_active
    and p.status = 'ACTIVE'
));
