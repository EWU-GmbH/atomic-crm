-- EWU AtomicCRM: Berater- und Dozenten-Auswahl (public.cds_consultants)
-- Datum: 28.12.2026
-- Zweck:
--   1. Ersetzt rohe CDS-UUID-Eingabefelder im Deal-Formular durch eine echte Auswahlliste.
--   2. Bildet sowohl AVGS-Berater mit CDS-Profil-UUID (cds_profile_id) als auch
--      reine Selbstzahler- bzw. B2B-Berater ohne AVGS/CDS-Konto sauber ab.
--   3. Bewahrt die bestehende CDS-Übergabe-Kompatibilität über cds_profile_id.

create table if not exists public.cds_consultants (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  full_name text not null check (length(btrim(full_name)) > 0),
  short_code text null check (short_code is null or length(btrim(short_code)) > 0),
  email text null,
  -- Optional: UUID aus CDS public.profiles.id.
  -- Für reine Selbstzahler-/B2B-Berater ohne AVGS-CDS-Konto darf dieses Feld NULL bleiben.
  cds_profile_id uuid unique null,
  does_avgs boolean not null default false,
  does_selbstzahler boolean not null default true,
  does_b2b boolean not null default false,
  status text not null default 'aktiv' check (status in ('aktiv', 'inaktiv')),
  notes text null,
  constraint cds_consultants_scope_check check (
    does_avgs or does_selbstzahler or does_b2b
  )
);

comment on table public.cds_consultants is
  'Berater- und Dozenten-Stamm für AtomicCRM. Enthält AVGS-Berater (optional mit CDS-Profil-UUID) sowie reine Selbstzahler- und B2B-Berater.';

comment on column public.cds_consultants.cds_profile_id is
  'Optionale UUID aus CDS public.profiles.id. Leer zulässig für Berater ohne AVGS/CDS-Profil.';

create index if not exists cds_consultants_status_full_name_idx
  on public.cds_consultants using btree (status, full_name);

create index if not exists deals_sourced_by_consultant_id_idx
  on public.deals using btree (sourced_by_consultant_id)
  where sourced_by_consultant_id is not null;

-- Aktualisierungs-Trigger für updated_at (nicht über PostgREST aufrufbar)
create or replace function public.set_cds_consultants_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.set_cds_consultants_updated_at()
  from public, anon, authenticated;

drop trigger if exists trg_cds_consultants_updated_at on public.cds_consultants;
create trigger trg_cds_consultants_updated_at
  before update on public.cds_consultants
  for each row
  execute function public.set_cds_consultants_updated_at();

-- Fremdschlüssel auf public.deals (nur anlegen, falls noch nicht vorhanden)
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'deals_consultant_id_fkey'
      and conrelid = 'public.deals'::regclass
  ) then
    alter table public.deals
      add constraint deals_consultant_id_fkey
      foreign key (consultant_id)
      references public.cds_consultants (id)
      on delete set null;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'deals_sourced_by_consultant_id_fkey'
      and conrelid = 'public.deals'::regclass
  ) then
    alter table public.deals
      add constraint deals_sourced_by_consultant_id_fkey
      foreign key (sourced_by_consultant_id)
      references public.cds_consultants (id)
      on delete set null;
  end if;
end $$;

-- RLS & Rechte
alter table public.cds_consultants enable row level security;

revoke all on public.cds_consultants from anon;
grant select, insert, update, delete on public.cds_consultants to authenticated, service_role;

drop policy if exists "ewu_cds_consultants_select" on public.cds_consultants;
create policy "ewu_cds_consultants_select" on public.cds_consultants
  for select to authenticated
  using ((select private.current_sales_id()) is not null);

drop policy if exists "ewu_cds_consultants_insert" on public.cds_consultants;
create policy "ewu_cds_consultants_insert" on public.cds_consultants
  for insert to authenticated
  with check ((select private.is_active_admin()));

drop policy if exists "ewu_cds_consultants_update" on public.cds_consultants;
create policy "ewu_cds_consultants_update" on public.cds_consultants
  for update to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));

drop policy if exists "ewu_cds_consultants_delete" on public.cds_consultants;
create policy "ewu_cds_consultants_delete" on public.cds_consultants
  for delete to authenticated
  using ((select private.is_active_admin()));
