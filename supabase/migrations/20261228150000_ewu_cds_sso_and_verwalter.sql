-- EWU AtomicCRM: CDS-SSO-Verknüpfung (cds_profile_id) für Verwalter & Administratoren
-- Stand: 28.12.2026

alter table public.sales
  add column if not exists cds_profile_id uuid;

create unique index if not exists uq_sales_cds_profile_id
  on public.sales (cds_profile_id)
  where cds_profile_id is not null;

-- Bestehendes Admin-Profil (Jörg Wallberg) mit seinem aktiven CDS-Profil verknüpfen
update public.sales
set cds_profile_id = '25457d50-f0a7-4d03-aaa4-f6080023a411'
where lower(email::text) = 'jw@ewu-web.de'
  and cds_profile_id is null;
