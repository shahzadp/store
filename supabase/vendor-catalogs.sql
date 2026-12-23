-- ════════════════════════════════════════════════════════════════════════════
--  Vendor catalog pipeline - run once in the STORE's Supabase project
--  (SQL Editor → New query → Run). Safe to re-run.
--
--  vendor_catalogs: each vendor's latest published catalog, written by the
--    `vendor-catalog` Edge Function when that vendor's webhook fires.
--  vendor_secrets: one shared secret per vendor, stored only as a SHA-256
--    hash. The secret identifies the vendor, so a webhook cannot claim to be
--    someone else. No policy = only the service role (the function) can read.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.vendor_catalogs (
  vendor      text        primary key,
  catalog_sql text        not null,
  updated_at  timestamptz not null default now()
);

alter table public.vendor_catalogs enable row level security;

drop policy if exists "Anyone can read vendor catalogs" on public.vendor_catalogs;
create policy "Anyone can read vendor catalogs"
  on public.vendor_catalogs for select
  using (true);

grant select on public.vendor_catalogs to anon, authenticated;

create table if not exists public.vendor_secrets (
  vendor      text        primary key,
  secret_hash text        not null unique,
  created_at  timestamptz not null default now()
);

alter table public.vendor_secrets enable row level security;

-- Deliberately no policies: only the service role (the Edge Function) reads it.

-- Vendors whose shop is the simple products schema (like Mughal Pakwan): each
-- product row is mirrored here, keyed by its id in the vendor's own project.
create table if not exists public.vendor_products (
  vendor      text        not null,
  source_id   text        not null,
  name        text        not null default '',
  pieces      text        not null default '',
  price_paisa bigint      not null default 0,
  photo_url   text,
  in_stock    boolean     not null default true,
  updated_at  timestamptz not null default now(),
  primary key (vendor, source_id)
);

alter table public.vendor_products enable row level security;

drop policy if exists "Anyone can read vendor products" on public.vendor_products;
create policy "Anyone can read vendor products"
  on public.vendor_products for select
  using (true);

grant select on public.vendor_products to anon, authenticated;

-- Vendors name their columns (and their money) their own way. This row maps one
-- vendor's product shape to the store's: a column path like `data.price_cents`,
-- whether that number is rupees or paisa, and a stock field that may be a
-- boolean or a quantity. No row means the simple default schema.
create table if not exists public.vendor_sync_config (
  vendor       text        primary key,
  id_field     text        not null default 'id',
  name_field   text        not null default 'name',
  pieces_field text        not null default 'pieces',
  price_field  text        not null default 'price',
  price_unit   text        not null default 'rupees' check (price_unit in ('rupees', 'paisa')),
  photo_field  text        not null default 'photo_url',
  stock_field  text        not null default 'in_stock',
  -- The category a newly imported product gets. Existing products keep the
  -- category they already have.
  default_category text   not null default 'General',
  updated_at   timestamptz not null default now()
);

-- The table predates default_category; create table if not exists cannot add it.
alter table public.vendor_sync_config
  add column if not exists default_category text not null default 'General';

alter table public.vendor_sync_config enable row level security;

-- No policies: the Edge Function (service role) reads it.
grant select, insert, update, delete on public.vendor_sync_config to service_role;

-- The Edge Function authenticates as service_role and writes these tables.
-- Tables created in the SQL editor do not automatically carry the default
-- grants, so without these the receiver gets "permission denied".
grant usage on schema public to service_role;
grant select on public.vendor_secrets to service_role;
grant select, insert, update, delete on public.vendor_catalogs to service_role;
grant select, insert, update, delete on public.vendor_products to service_role;

-- The Edge Function also auto-merges mirrored vendor products into the
-- published catalog. It reads catalog_files and publishes through one atomic
-- RPC so concurrent vendor webhooks cannot overwrite each other's changes.
grant select on public.catalog_files to service_role;

create or replace function public.publish_catalog(
  p_sql text,
  p_json text,
  p_expected_sql_updated_at timestamptz,
  p_expected_json_updated_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_sql_ts timestamptz;
  v_json_ts timestamptz;
begin
  -- Lock both rows first; a second concurrent publish waits here, then sees
  -- the new timestamps and returns false so the Edge Function retries against
  -- the latest catalog instead of clobbering the first publish.
  select updated_at into v_sql_ts
    from public.catalog_files where name = 'catalog.sql' for update;
  select updated_at into v_json_ts
    from public.catalog_files where name = 'catalog.json' for update;

  if v_sql_ts is null or v_json_ts is null then
    return false;
  end if;
  if v_sql_ts is distinct from p_expected_sql_updated_at
     or v_json_ts is distinct from p_expected_json_updated_at then
    return false;
  end if;

  update public.catalog_files
     set content = p_sql, updated_at = v_now
   where name = 'catalog.sql';
  update public.catalog_files
     set content = p_json, updated_at = v_now
   where name = 'catalog.json';

  insert into public.catalog_history (catalog_sql, catalog_json)
  values (p_sql, p_json);
  return true;
end;
$$;

revoke all on function public.publish_catalog(text, text, timestamptz, timestamptz) from public;
revoke all on function public.publish_catalog(text, text, timestamptz, timestamptz) from anon, authenticated;
grant execute on function public.publish_catalog(text, text, timestamptz, timestamptz) to service_role;

-- Add a vendor (the hash is generated from the raw secret - never store the
-- secret itself). Template:
--
--   insert into public.vendor_secrets (vendor, secret_hash)
--   values ('Vendor Name', '<sha256 hex of the secret>')
--   on conflict (vendor) do update set secret_hash = excluded.secret_hash;
--
-- The onboarding script does the same thing without a manual step: it carries a
-- one-time invite, and the vendor's first webhook spends it.

-- One-time invite for a new vendor. Only the code's hash is stored; the raw
-- code lives in the generated onboarding SQL the vendor runs.
create table if not exists public.vendor_invites (
  code_hash  text        primary key,
  vendor     text        not null,
  expires_at timestamptz not null default now() + interval '90 days',
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

alter table public.vendor_invites enable row level security;

-- No policies: the Edge Function (service role) is the only reader/writer.
grant select, insert, update on public.vendor_invites to service_role;

-- Spends an invite and registers the vendor's secret atomically. Returns the
-- vendor name, or null when the invite is missing, expired or already used.
create or replace function public.claim_vendor_invite(
  p_code_hash text,
  p_secret_hash text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor text;
begin
  update public.vendor_invites
     set used_at = now()
   where code_hash = p_code_hash
     and used_at is null
     and expires_at > now()
  returning vendor into v_vendor;

  if v_vendor is null then
    return null;
  end if;

  if exists (select 1 from public.vendor_secrets where vendor = v_vendor) then
    -- Raising rolls the update back, so the invite stays usable. A fresh
    -- invite must never silently re-key an existing vendor.
    raise exception 'vendor % is already registered', v_vendor;
  end if;

  insert into public.vendor_secrets (vendor, secret_hash)
  values (v_vendor, p_secret_hash);

  return v_vendor;
end;
$$;

revoke all on function public.claim_vendor_invite(text, text) from public;
revoke all on function public.claim_vendor_invite(text, text) from anon, authenticated;
grant execute on function public.claim_vendor_invite(text, text) to service_role;
