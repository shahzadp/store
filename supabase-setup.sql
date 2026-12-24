-- ════════════════════════════════════════════════════════════════════════════
--  Store catalog in Supabase
--  Run once in: Supabase Dashboard → SQL Editor → New query → Run.
--  Safe to re-run (it replaces its own policies).
--
--  The repo's catalog.sql stays the source of truth and the offline fallback.
--  This table holds the *published* copy: the storefront prefers it when it
--  answers, and the admin panel upserts it after signing in, so a publish is
--  live without redeploying the site. A history table keeps the previous
--  publishes so a bad one can be restored from the admin panel.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. The published catalog ─────────────────────────────────────────────────
create table if not exists public.catalog_files (
  name        text        primary key check (name in ('catalog.sql', 'catalog.json')),
  content     text        not null,
  updated_at  timestamptz not null default now()
);

alter table public.catalog_files enable row level security;

-- Anyone may read it: the storefront and the Android app both need the catalog.
drop policy if exists "Anyone can read the catalog" on public.catalog_files;
create policy "Anyone can read the catalog"
  on public.catalog_files for select
  using (true);

-- Only a signed-in admin may publish.
drop policy if exists "Admin can insert the catalog" on public.catalog_files;
create policy "Admin can insert the catalog"
  on public.catalog_files for insert
  to authenticated
  with check (true);

drop policy if exists "Admin can update the catalog" on public.catalog_files;
create policy "Admin can update the catalog"
  on public.catalog_files for update
  to authenticated
  using (true);

drop policy if exists "Admin can delete the catalog" on public.catalog_files;
create policy "Admin can delete the catalog"
  on public.catalog_files for delete
  to authenticated
  using (true);

grant select on public.catalog_files to anon, authenticated;
grant insert, update, delete on public.catalog_files to authenticated, service_role;

-- ── 2. Publish history ──────────────────────────────────────────────────────
-- One row per publish, holding both files, so "Restore" in the admin panel is
-- a single read and a single upsert.
create table if not exists public.catalog_history (
  id           bigint generated always as identity primary key,
  catalog_sql  text        not null,
  catalog_json text,
  published_at timestamptz not null default now()
);

alter table public.catalog_history enable row level security;

drop policy if exists "Admin can read the history" on public.catalog_history;
create policy "Admin can read the history"
  on public.catalog_history for select
  to authenticated
  using (true);

drop policy if exists "Admin can add to the history" on public.catalog_history;
create policy "Admin can add to the history"
  on public.catalog_history for insert
  to authenticated
  with check (true);

drop policy if exists "Admin can delete the history" on public.catalog_history;
create policy "Admin can delete the history"
  on public.catalog_history for delete
  to authenticated
  using (true);

grant select, insert, delete on public.catalog_history to authenticated, service_role;
grant usage, select on sequence public.catalog_history_id_seq to authenticated;

-- ── 3. Product images ──────────────────────────────────────────────────────
-- Public read (the storefront shows them); uploads only from the signed-in
-- admin. The admin panel stores each uploaded photo here and saves its public
-- URL in the catalog's image_url.
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = true;

drop policy if exists "Anyone can view product images" on storage.objects;
create policy "Anyone can view product images"
  on storage.objects for select
  using (bucket_id = 'product-images');

drop policy if exists "Admin can upload product images" on storage.objects;
create policy "Admin can upload product images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'product-images');

drop policy if exists "Admin can delete product images" on storage.objects;
create policy "Admin can delete product images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-images');
