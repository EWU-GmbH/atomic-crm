-- EWU AtomicCRM: M365 Graph Postfächer (@karriere.haus) der 8 aktiven CDS-Verwalter anlegen
-- Stand: 28.12.2026
-- Jedes persönliche Verwalter-Postfach wird fest mit sales.id verknüpft (owner_sales_id + mailbox_access).
-- initial_lookback_days = 0 (greift ab Aktivierung, kein Historien-Flooding).

with verwalter_m365(email_address, display_name, cds_profile_id) as (
  values
    ('fb@karriere.haus', 'Falk Bosse (Karriere.Haus)', '0e671fed-e388-4797-a342-a41b52f8fe7f'::uuid),
    ('pb@karriere.haus', 'Patricia Bugiel (Karriere.Haus)', '81364a58-1632-411b-a735-61ab14e22df7'::uuid),
    ('l.foedisch@karriere.haus', 'Louisa Födisch (Karriere.Haus)', 'c4a09533-2e8c-4569-85ba-9ca4e1b17b59'::uuid),
    ('dg@karriere.haus', 'Diana Guschock (Karriere.Haus)', 'a333008e-bfff-4b8c-986d-a57b1c460808'::uuid),
    ('bk@karriere.haus', 'Bruno Kermes (Karriere.Haus)', 'be5f9b19-604d-47b9-b3f4-ad7e13cd59a1'::uuid),
    ('ak@karriere.haus', 'Anastasiya Krauchuk (Karriere.Haus)', '9550d741-7dcf-49e4-b62b-de29facdc5c7'::uuid),
    ('dm@karriere.haus', 'Diana Mazmanyan (Karriere.Haus)', 'ad7078b9-6232-4ab9-8ac3-b43b5fa2e4a8'::uuid),
    ('vv@karriere.haus', 'Voldomyr Vovk (Karriere.Haus)', 'd395e9fb-2f32-4ea3-93ce-a6c24e530e8a'::uuid)
),
resolved as (
  select
    v.email_address,
    v.display_name,
    s.id as owner_sales_id
  from verwalter_m365 v
  join public.sales s on s.cds_profile_id = v.cds_profile_id
),
upserted as (
  insert into public.mailboxes (
    email_address,
    display_name,
    provider,
    sync_runtime,
    status,
    is_shared,
    owner_sales_id,
    initial_lookback_days
  )
  select
    r.email_address,
    r.display_name,
    'm365_graph',
    'edge_graph',
    'active',
    false,
    r.owner_sales_id,
    0
  from resolved r
  on conflict (email_address) do update
    set display_name = excluded.display_name,
        provider = 'm365_graph',
        sync_runtime = 'edge_graph',
        status = 'active',
        is_shared = false,
        owner_sales_id = excluded.owner_sales_id,
        updated_at = now()
  returning id, owner_sales_id
)
insert into public.mailbox_access (mailbox_id, sales_id, role)
select u.id, u.owner_sales_id, 'owner'
from upserted u
on conflict (mailbox_id, sales_id) do update set role = 'owner';
