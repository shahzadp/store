# Vendor onboarding

How a vendor's shop feeds Alex Store, what was done for Mughal Pakwan, and how
much of the next one can be automated.

## The pipeline

```
vendor's Supabase project  (the source of truth)
        |
        |  database webhook, x-vendor-secret: <raw secret>
        v
Store Edge Function `vendor-catalog`
        |
        +--> vendor_products   (simple products schema, mirrored)
        +--> vendor_catalogs   (a vendor running the same admin)
        |
        v
catalog_files (catalog.sql + catalog.json)  ->  storefront and Android app
```

Store project: `eyiyoluyrkgtquvqipxk`.
Function: `https://eyiyoluyrkgtquvqipxk.supabase.co/functions/v1/vendor-catalog`.

The tables and the atomic publish RPC are defined in
`supabase/vendor-catalogs.sql`. The receiver is
`supabase/functions/vendor-catalog/index.ts`; the catalog file generators it
shares with the admin are in `catalog-files.ts`.

## Two shapes a vendor can send

1. **`catalog_files` row** - the vendor runs the same admin panel as the store.
   The webhook posts `record.name = 'catalog.sql'` and `record.content`, and the
   function stores it in `vendor_catalogs`.

2. **`products` row** - the vendor has the simple shop schema. The webhook posts
   an INSERT, UPDATE or DELETE with `id`, `name`, `pieces`, `price`, `photo_url`
   and `in_stock`. The function mirrors the row into `vendor_products`, merges it
   into the published catalog tagged with the vendor's name, embeds it with the
   same ternlight model the admin uses, and publishes through
   `publish_catalog`. A delete removes the product from the catalog.

## What was done for Mughal Pakwan

- The vendor profile is in the store catalog: Frozen Foods, the vendor's
  WhatsApp number, the TikTok profile link, and a blue check mark.
- The uncle's Supabase project stays the source of truth. Nothing in this repo
  writes to it.
- A shared webhook secret was generated for the vendor. Only its SHA-256 hash is
  stored, in `vendor_secrets`. The raw secret is deliberately not in this repo,
  in the catalog, or in this document.
- Product webhooks are mirrored into `vendor_products` and merged into the live
  catalog, so the vendor page and the app update without a redeploy.
- The vendor page and the Android app read the merged catalog, not the
  vendor's project directly.

## Vendor shapes are not uniform

The simple schema is a default, not a requirement. Mughal Pakwan's table was
minimal - an id, a name, a pieces line, a price in rupees, a photo URL and a
stock flag - which is why the price is multiplied by 100 and the pieces line
becomes both the description and the `Pieces` spec.

Every vendor brings their own naming and their own money. Rather than fork the
Edge Function, a differing shop gets a row in `vendor_sync_config`:

| column | meaning | default |
| --- | --- | --- |
| `id_field` | product id | `id` |
| `name_field` | product name | `name` |
| `pieces_field` | pack-size line | `pieces` |
| `price_field` | price column | `price` |
| `price_unit` | `rupees` or `paisa` | `rupees` |
| `photo_field` | image URL column | `photo_url` |
| `stock_field` | boolean or quantity | `in_stock` |

Examples:

```sql
-- A shop that charges in paisa under a different column name.
insert into public.vendor_sync_config (vendor, price_field, price_unit)
values ('Vendor Name', 'amount', 'paisa');

-- A shop whose product JSON is nested and whose stock is a quantity.
insert into public.vendor_sync_config
  (vendor, id_field, name_field, price_field, price_unit, photo_field, stock_field)
values
  ('Vendor Name', 'data.product_id', 'data.title', 'data.price_cents', 'paisa',
   'data.image', 'stock');
```

Dot paths read nested JSON. A numeric stock field is a quantity (`0` is out of
stock). If the configured price field is absent, `price_cents` is still read as
paisa; if the photo field is absent, `image_url` is still read.

When a table is too complex for a mapping, normalise it on the vendor side: a
view or trigger that writes one flat row is easier to reason about than an
ever-growing adapter here.

The store trades in PKR only. A vendor priced in another currency must convert
before the webhook - there is no exchange rate in this pipeline.

## What is not recorded

- The raw webhook secret. That is intentional: it is a credential, and the hash
  in `vendor_secrets` is all the store needs.
- A complete click-by-click runbook of the original setup.

The durable record is the code: `supabase/vendor-catalogs.sql`, the
`supabase/functions/vendor-catalog/` function, and this file.

## Automating the next vendor

From least to most access:

### 1. One generated SQL script (built)

    node scripts/vendor-onboarding.mjs --name "Vendor Name"

This creates a single-use invite in `vendor_invites`, generates a webhook
secret, and fills `supabase/vendor-onboarding.template.sql`. The output file
(default `D:\dev\Scratch\vendor-onboarding-<vendor>.sql`) contains the secret,
so it is never committed.

The vendor runs that one file once in their Supabase SQL editor. It creates the
`products` table, the photo bucket and policies, enables `pg_net`, and installs
the webhook trigger. The trigger carries both the secret and the invite; the
first product change spends the invite and registers the vendor in
`vendor_secrets` automatically. There is no second snippet to run afterwards.

The vendor still: creates a Supabase project, runs the script, adds products.
No step-by-step rabbit hole, and no long-lived keys leave their hands.

### 2. Token-assisted provisioning

The vendor supplies a short-lived Supabase personal access token (or database
connection). An Edge Function uses the Management API to run the same setup and
create the webhook automatically, then the token is discarded and the vendor
revokes it.

The vendor still: creates the project, pastes the token once.

### 3. Hosted multi-tenant vendor catalog

Vendors do not create Supabase at all. They use our admin, and their rows live
in the store's project keyed by vendor, with row-level security per vendor.

This is the most automated, but it changes who owns the data and needs a vendor
sign-in and per-vendor RLS. It is a product decision, not just plumbing.

## Limits

- We cannot create a Supabase account, approve its billing, or link a project on
  someone else's behalf without them authorising it.
- We should not keep a vendor's personal access token after provisioning.
- Any automation that writes to a vendor's project must be one the vendor can
  review before it runs.

## Verification checklist for a new vendor

- [ ] `vendor_invites` has the vendor's one-time invite.
- [ ] The vendor webhook sends `x-vendor-secret` and `x-vendor-invite`.
- [ ] The first product change spends the invite and fills `vendor_secrets`.
- [ ] `vendor_secrets` has the vendor's secret hash.
- [ ] A test insert appears in `vendor_products` and in the live catalog.
- [ ] An update changes the name, price or photo.
- [ ] A delete removes the product.
- [ ] The storefront vendor page and the app both show it.
