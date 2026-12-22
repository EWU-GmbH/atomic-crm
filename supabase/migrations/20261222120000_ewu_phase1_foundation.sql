-- EWU AtomicCRM Phase-1 Foundation Migration
-- Stand: 22.12.2026
-- Scope:
--   1. Freelancer-Isolation via Postgres RLS (sales_id = eigene Datensätze, Admins sehen alles, Offboarding sperrt sofort)
--   2. Storage-Policies für privaten Bucket `attachments` (User-Prefix + Admin)
--   3. EWU-Pflichtfelder an `deals` und `contacts` + CDS-Übergabefelder
--   4. Zentrale Lieferantenverwaltung (`suppliers`, `deal_suppliers`)
--   5. Angebotsverwaltung (`offers`: Positionsangebot & Konzeptangebot)
--   6. Automatischer IMAP-Mail-Sync (`email_sync_logs`, `email_sync_blocklist`)
--   7. Indizes auf allen RLS- und Fremdschlüssel-Spalten

-- ============================================================================
-- 1. Private RLS-Helper-Funktionen (nicht über PostgREST exponiert)
-- ============================================================================

create schema if not exists private;

create or replace function private.current_sales_id()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.sales s
  where s.user_id = (select auth.uid())
    and s.disabled = false
  limit 1;
$$;

create or replace function private.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sales s
    where s.user_id = (select auth.uid())
      and s.administrator = true
      and s.disabled = false
  );
$$;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;

revoke execute on function private.current_sales_id() from public, anon;
grant execute on function private.current_sales_id() to authenticated, service_role;

revoke execute on function private.is_active_admin() from public, anon;
grant execute on function private.is_active_admin() to authenticated, service_role;

-- Update public.is_admin() so disabled admins are immediately blocked too
create or replace function public.is_admin()
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
begin
  return private.is_active_admin();
end;
$$;

-- Enforce sales_id ownership on insert for non-admins
create or replace function public.set_sales_id_default()
returns trigger
language plpgsql
set search_path to ''
as $$
declare
  v_sales_id bigint;
  v_is_admin boolean;
begin
  v_sales_id := private.current_sales_id();
  v_is_admin := private.is_active_admin();

  if v_sales_id is null then
    -- Service role / background migration context: keep provided sales_id
    if current_user in ('postgres', 'service_role', 'supabase_admin') then
      return new;
    end if;
    raise exception 'Active sales profile required';
  end if;

  if not v_is_admin then
    new.sales_id := v_sales_id;
  elsif new.sales_id is null then
    new.sales_id := v_sales_id;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 2. EWU-Pflichtfelder & CDS-Schnittstellenfelder auf bestehenden Tabellen
-- ============================================================================

alter table public.contacts
  add column if not exists lead_quelle text not null default 'ewu'
    constraint contacts_lead_quelle_check check (lead_quelle in ('eigenakquise', 'ewu')),
  add column if not exists linkedin_import_message text,
  add column if not exists linkedin_imported_at timestamp with time zone;

alter table public.deals
  add column if not exists geschaeftstyp text not null default 'b2b'
    constraint deals_geschaeftstyp_check check (geschaeftstyp in ('selbstzahler', 'b2b')),
  add column if not exists durchfuehrungsform text not null default 'einzel'
    constraint deals_durchfuehrungsform_check check (durchfuehrungsform in ('einzel', 'gruppe_workshop', 'mischform')),
  add column if not exists lead_quelle text not null default 'ewu'
    constraint deals_lead_quelle_check check (lead_quelle in ('eigenakquise', 'ewu')),
  add column if not exists rechnungstraeger text not null default 'ewu_dr_wallberg_partner_gmbh'
    constraint deals_rechnungstraeger_check check (rechnungstraeger in ('ewu_gmbh', 'ewu_dr_wallberg_partner_gmbh')),
  add column if not exists consultant_id uuid,
  add column if not exists sourced_by_consultant_id uuid,
  add column if not exists service_from date,
  add column if not exists service_to date,
  add column if not exists consultant_fee_mode text not null default 'fixed_unit_rate'
    constraint deals_consultant_fee_mode_check check (consultant_fee_mode in ('fixed_unit_rate', 'flat_fee', 'revenue_share')),
  add column if not exists consultant_net_rate_eur numeric(12, 2)
    constraint deals_consultant_net_rate_check check (consultant_net_rate_eur is null or consultant_net_rate_eur >= 0),
  add column if not exists consultant_share_percent numeric(5, 2)
    constraint deals_consultant_share_percent_check check (consultant_share_percent is null or (consultant_share_percent >= 0 and consultant_share_percent <= 100)),
  add column if not exists acquisition_bonus_net_eur numeric(12, 2)
    constraint deals_acquisition_bonus_check check (acquisition_bonus_net_eur is null or acquisition_bonus_net_eur >= 0),
  add column if not exists customer_vat_treatment text not null default 'taxable_19'
    constraint deals_customer_vat_treatment_check check (customer_vat_treatment in ('taxable_19', 'exempt_4_21')),
  add column if not exists cds_line_items jsonb not null default '[]'::jsonb
    constraint deals_cds_line_items_is_array check (jsonb_typeof(cds_line_items) = 'array'),
  add column if not exists cds_project_id uuid,
  add column if not exists cds_synced_at timestamp with time zone,
  add column if not exists cds_sync_status text not null default 'pending'
    constraint deals_cds_sync_status_check check (cds_sync_status in ('pending', 'ready', 'synced', 'error')),
  add column if not exists cds_sync_error text,
  add constraint deals_service_period_check check (service_to is null or service_from is null or service_to >= service_from);

-- Update contacts_summary view (security_invoker = on bleibt zwingend erhalten)
drop view if exists public.contacts_summary;
create view public.contacts_summary with (security_invoker = on) as
select
    co.id,
    co.first_name,
    co.last_name,
    co.gender,
    co.title,
    co.background,
    co.avatar,
    co.first_seen,
    co.last_seen,
    co.has_newsletter,
    co.status,
    co.tags,
    co.company_id,
    co.sales_id,
    co.linkedin_url,
    co.email_jsonb,
    co.phone_jsonb,
    co.lead_quelle,
    co.linkedin_import_message,
    co.linkedin_imported_at,
    (jsonb_path_query_array(co.email_jsonb, '$[*]."email"'))::text as email_fts,
    (jsonb_path_query_array(co.phone_jsonb, '$[*]."number"'))::text as phone_fts,
    c.name as company_name,
    count(distinct t.id) filter (where t.done_date is null) as nb_tasks
from public.contacts co
    left join public.tasks t on co.id = t.contact_id
    left join public.companies c on co.company_id = c.id
group by co.id, c.name;

-- ============================================================================
-- 3. Neue Tabellen: Lieferanten, Angebote, IMAP-Mail-Sync
-- ============================================================================

create table if not exists public.suppliers (
    id bigint generated by default as identity primary key,
    created_at timestamp with time zone not null default now(),
    updated_at timestamp with time zone not null default now(),
    name text not null,
    category text not null default 'sonstiges'
      constraint suppliers_category_check check (category in ('trainer', 'raum', 'technik', 'druck', 'software', 'catering', 'sonstiges')),
    contact_name text,
    email extensions.citext,
    phone text,
    website extensions.citext,
    address text,
    zipcode text,
    city text,
    country text default 'Deutschland',
    terms text,
    status text not null default 'aktiv'
      constraint suppliers_status_check check (status in ('aktiv', 'archiviert')),
    notes text,
    documents jsonb[],
    sales_id bigint references public.sales(id)
);

create table if not exists public.deal_suppliers (
    id bigint generated by default as identity primary key,
    deal_id bigint not null references public.deals(id) on update cascade on delete cascade,
    supplier_id bigint not null references public.suppliers(id) on update cascade on delete restrict,
    planned_cost numeric(12, 2),
    notes text,
    created_at timestamp with time zone not null default now(),
    constraint deal_suppliers_unique unique (deal_id, supplier_id)
);

create table if not exists public.offers (
    id bigint generated by default as identity primary key,
    created_at timestamp with time zone not null default now(),
    updated_at timestamp with time zone not null default now(),
    deal_id bigint not null references public.deals(id) on update cascade on delete cascade,
    sales_id bigint references public.sales(id),
    offer_number text not null,
    version integer not null default 1 check (version >= 1),
    template_type text not null
      constraint offers_template_type_check check (template_type in ('positionsangebot', 'konzeptangebot')),
    rechnungstraeger text not null
      constraint offers_rechnungstraeger_check check (rechnungstraeger in ('ewu_gmbh', 'ewu_dr_wallberg_partner_gmbh')),
    status text not null default 'entwurf'
      constraint offers_status_check check (status in ('entwurf', 'versendet', 'angenommen', 'abgelehnt')),
    title text not null,
    valid_until date,
    line_items jsonb not null default '[]'::jsonb
      constraint offers_line_items_is_array check (jsonb_typeof(line_items) = 'array'),
    concept_sections jsonb not null default '{}'::jsonb
      constraint offers_concept_sections_is_object check (jsonb_typeof(concept_sections) = 'object'),
    net_total numeric(12, 2) not null default 0,
    vat_rate numeric(5, 2) not null default 19.00,
    gross_total numeric(12, 2) not null default 0,
    pdf_attachment jsonb,
    constraint offers_deal_version_unique unique (deal_id, version)
);

create table if not exists public.email_sync_logs (
    id bigint generated by default as identity primary key,
    created_at timestamp with time zone not null default now(),
    message_id text not null unique,
    mailbox text not null,
    direction text not null default 'inbound'
      constraint email_sync_logs_direction_check check (direction in ('inbound', 'outbound')),
    from_email extensions.citext not null,
    to_emails text[] not null default '{}'::text[],
    subject text,
    received_at timestamp with time zone not null,
    matched_contact_id bigint references public.contacts(id) on delete set null,
    matched_deal_id bigint references public.deals(id) on delete set null,
    contact_note_id bigint references public.contact_notes(id) on delete set null,
    sales_id bigint references public.sales(id),
    status text not null
      constraint email_sync_logs_status_check check (status in ('matched', 'unmatched', 'blocked', 'error')),
    error_message text
);

create table if not exists public.email_sync_blocklist (
    id bigint generated by default as identity primary key,
    created_at timestamp with time zone not null default now(),
    pattern text not null unique,
    reason text
);

create table if not exists public.email_sync_cursors (
    id bigint generated by default as identity primary key,
    mailbox extensions.citext not null,
    folder text not null default 'INBOX',
    uid_validity bigint,
    last_uid bigint not null default 0 check (last_uid >= 0),
    last_synced_at timestamp with time zone,
    last_error text,
    error_class text
      constraint email_sync_cursors_error_class_check check (
        error_class is null or error_class in ('transient_network', 'auth_failed', 'unknown')
      ),
    updated_at timestamp with time zone not null default now(),
    constraint email_sync_cursors_mailbox_folder_unique unique (mailbox, folder)
);

insert into public.email_sync_blocklist (pattern, reason) values
  ('noreply@', 'Automatische Systemmail'),
  ('no-reply@', 'Automatische Systemmail'),
  ('mailer-daemon@', 'Bounce-Meldung')
on conflict (pattern) do nothing;

-- Auto-populate sales_id on new tables
create or replace trigger set_suppliers_sales_id_trigger
    before insert on public.suppliers
    for each row execute function public.set_sales_id_default();

create or replace trigger set_offers_sales_id_trigger
    before insert on public.offers
    for each row execute function public.set_sales_id_default();

-- ============================================================================
-- 4. Offboarding-Helper: Admin-only Neuzuweisung bei deaktiviertem Freelancer
-- ============================================================================

create or replace function public.reassign_sales_records(
    p_from_sales_id bigint,
    p_to_sales_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_companies int := 0;
  v_contacts int := 0;
  v_deals int := 0;
  v_tasks int := 0;
  v_contact_notes int := 0;
  v_deal_notes int := 0;
  v_offers int := 0;
begin
  if not private.is_active_admin() then
    raise exception 'Nur Administratoren dürfen Datensätze neu zuweisen';
  end if;

  if p_from_sales_id is null or p_to_sales_id is null or p_from_sales_id = p_to_sales_id then
    raise exception 'Ungültige sales_id-Parameter für die Neuzuweisung';
  end if;

  if not exists (select 1 from public.sales where id = p_to_sales_id and disabled = false) then
    raise exception 'Ziel-Benutzer existiert nicht oder ist deaktiviert';
  end if;

  update public.companies set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_companies = row_count;

  update public.contacts set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_contacts = row_count;

  update public.deals set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_deals = row_count;

  update public.tasks set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_tasks = row_count;

  update public.contact_notes set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_contact_notes = row_count;

  update public.deal_notes set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_deal_notes = row_count;

  update public.offers set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_offers = row_count;

  return jsonb_build_object(
    'companies', v_companies,
    'contacts', v_contacts,
    'deals', v_deals,
    'tasks', v_tasks,
    'contact_notes', v_contact_notes,
    'deal_notes', v_deal_notes,
    'offers', v_offers
  );
end;
$$;

revoke execute on function public.reassign_sales_records(bigint, bigint) from public, anon;
grant execute on function public.reassign_sales_records(bigint, bigint) to authenticated, service_role;

-- Harden merge_contacts so disabled users cannot call it and freelancers can only merge own contacts
create or replace function public.merge_contacts(loser_id bigint, winner_id bigint)
returns bigint
language plpgsql
set search_path to 'public'
as $$
declare
  v_sales_id bigint := private.current_sales_id();
  v_is_admin boolean := private.is_active_admin();
  winner_contact contacts%rowtype;
  loser_contact contacts%rowtype;
  deal_record record;
  merged_emails jsonb;
  merged_phones jsonb;
  merged_tags bigint[];
  winner_emails jsonb;
  loser_emails jsonb;
  winner_phones jsonb;
  loser_phones jsonb;
  email_map jsonb;
  phone_map jsonb;
begin
  if v_sales_id is null then
    raise exception 'Active sales profile required';
  end if;

  select * into winner_contact from contacts where id = winner_id;
  select * into loser_contact from contacts where id = loser_id;

  if winner_contact is null or loser_contact is null then
    raise exception 'Contact not found';
  end if;

  if not v_is_admin and (winner_contact.sales_id is distinct from v_sales_id or loser_contact.sales_id is distinct from v_sales_id) then
    raise exception 'Not authorized to merge contacts owned by another user';
  end if;

  update tasks set contact_id = winner_id where contact_id = loser_id;
  update contact_notes set contact_id = winner_id where contact_id = loser_id;

  for deal_record in
    select id, contact_ids
    from deals
    where contact_ids @> array[loser_id]
  loop
    update deals
    set contact_ids = (
      select array(
        select distinct unnest(
          array_remove(deal_record.contact_ids, loser_id) || array[winner_id]
        )
      )
    )
    where id = deal_record.id;
  end loop;

  winner_emails := coalesce(winner_contact.email_jsonb, '[]'::jsonb);
  loser_emails := coalesce(loser_contact.email_jsonb, '[]'::jsonb);
  email_map := '{}'::jsonb;

  if jsonb_array_length(winner_emails) > 0 then
    for i in 0..jsonb_array_length(winner_emails)-1 loop
      email_map := email_map || jsonb_build_object(winner_emails->i->>'email', winner_emails->i);
    end loop;
  end if;

  if jsonb_array_length(loser_emails) > 0 then
    for i in 0..jsonb_array_length(loser_emails)-1 loop
      if not email_map ? (loser_emails->i->>'email') then
        email_map := email_map || jsonb_build_object(loser_emails->i->>'email', loser_emails->i);
      end if;
    end loop;
  end if;

  merged_emails := coalesce((select jsonb_agg(value) from jsonb_each(email_map)), '[]'::jsonb);

  winner_phones := coalesce(winner_contact.phone_jsonb, '[]'::jsonb);
  loser_phones := coalesce(loser_contact.phone_jsonb, '[]'::jsonb);
  phone_map := '{}'::jsonb;

  if jsonb_array_length(winner_phones) > 0 then
    for i in 0..jsonb_array_length(winner_phones)-1 loop
      phone_map := phone_map || jsonb_build_object(winner_phones->i->>'number', winner_phones->i);
    end loop;
  end if;

  if jsonb_array_length(loser_phones) > 0 then
    for i in 0..jsonb_array_length(loser_phones)-1 loop
      if not phone_map ? (loser_phones->i->>'number') then
        phone_map := phone_map || jsonb_build_object(loser_phones->i->>'number', loser_phones->i);
      end if;
    end loop;
  end if;

  merged_phones := coalesce((select jsonb_agg(value) from jsonb_each(phone_map)), '[]'::jsonb);

  merged_tags := array(
    select distinct unnest(
      coalesce(winner_contact.tags, array[]::bigint[]) ||
      coalesce(loser_contact.tags, array[]::bigint[])
    )
  );

  update contacts set
    avatar = coalesce(winner_contact.avatar, loser_contact.avatar),
    gender = coalesce(winner_contact.gender, loser_contact.gender),
    first_name = coalesce(winner_contact.first_name, loser_contact.first_name),
    last_name = coalesce(winner_contact.last_name, loser_contact.last_name),
    title = coalesce(winner_contact.title, loser_contact.title),
    company_id = coalesce(winner_contact.company_id, loser_contact.company_id),
    email_jsonb = merged_emails,
    phone_jsonb = merged_phones,
    linkedin_url = coalesce(winner_contact.linkedin_url, loser_contact.linkedin_url),
    background = coalesce(winner_contact.background, loser_contact.background),
    has_newsletter = coalesce(winner_contact.has_newsletter, loser_contact.has_newsletter),
    first_seen = least(coalesce(winner_contact.first_seen, loser_contact.first_seen), coalesce(loser_contact.first_seen, winner_contact.first_seen)),
    last_seen = greatest(coalesce(winner_contact.last_seen, loser_contact.last_seen), coalesce(loser_contact.last_seen, winner_contact.last_seen)),
    sales_id = coalesce(winner_contact.sales_id, loser_contact.sales_id),
    tags = merged_tags
  where id = winner_id;

  delete from contacts where id = loser_id;
  return winner_id;
end;
$$;

-- ============================================================================
-- 5. Indizes auf allen RLS- und Schnittstellen-Spalten
-- ============================================================================

create index if not exists companies_sales_id_idx on public.companies using btree (sales_id);
create index if not exists contacts_sales_id_idx on public.contacts using btree (sales_id);
create index if not exists contacts_linkedin_url_idx on public.contacts using btree (lower(linkedin_url)) where linkedin_url is not null;
create index if not exists contact_notes_sales_id_idx on public.contact_notes using btree (sales_id);
create index if not exists deals_sales_id_idx on public.deals using btree (sales_id);
create index if not exists deals_geschaeftstyp_idx on public.deals using btree (geschaeftstyp);
create index if not exists deals_rechnungstraeger_idx on public.deals using btree (rechnungstraeger);
create index if not exists deals_consultant_id_idx on public.deals using btree (consultant_id) where consultant_id is not null;
create index if not exists deals_cds_sync_status_idx on public.deals using btree (cds_sync_status);
create index if not exists deal_notes_sales_id_idx on public.deal_notes using btree (sales_id);
create index if not exists tasks_sales_id_idx on public.tasks using btree (sales_id);
create index if not exists tasks_contact_id_idx on public.tasks using btree (contact_id);
create index if not exists suppliers_sales_id_idx on public.suppliers using btree (sales_id);
create index if not exists suppliers_category_status_idx on public.suppliers using btree (category, status);
create index if not exists deal_suppliers_deal_id_idx on public.deal_suppliers using btree (deal_id);
create index if not exists deal_suppliers_supplier_id_idx on public.deal_suppliers using btree (supplier_id);
create index if not exists offers_deal_id_idx on public.offers using btree (deal_id);
create index if not exists offers_sales_id_idx on public.offers using btree (sales_id);
create index if not exists email_sync_logs_sales_id_idx on public.email_sync_logs using btree (sales_id);
create index if not exists email_sync_logs_matched_contact_id_idx on public.email_sync_logs using btree (matched_contact_id);

-- ============================================================================
-- 6. Serverseitige Freelancer-Isolation via Postgres RLS (alle Tabellen)
-- ============================================================================

alter table public.suppliers enable row level security;
alter table public.deal_suppliers enable row level security;
alter table public.offers enable row level security;
alter table public.email_sync_logs enable row level security;
alter table public.email_sync_blocklist enable row level security;
alter table public.email_sync_cursors enable row level security;

-- Drop overly permissive upstream policies
drop policy if exists "Enable read access for authenticated users" on public.companies;
drop policy if exists "Enable insert for authenticated users only" on public.companies;
drop policy if exists "Enable update for authenticated users only" on public.companies;
drop policy if exists "Company Delete Policy" on public.companies;

drop policy if exists "Enable read access for authenticated users" on public.contacts;
drop policy if exists "Enable insert for authenticated users only" on public.contacts;
drop policy if exists "Enable update for authenticated users only" on public.contacts;
drop policy if exists "Contact Delete Policy" on public.contacts;

drop policy if exists "Enable read access for authenticated users" on public.contact_notes;
drop policy if exists "Enable insert for authenticated users only" on public.contact_notes;
drop policy if exists "Contact Notes Update policy" on public.contact_notes;
drop policy if exists "Contact Notes Delete Policy" on public.contact_notes;

drop policy if exists "Enable read access for authenticated users" on public.deals;
drop policy if exists "Enable insert for authenticated users only" on public.deals;
drop policy if exists "Enable update for authenticated users only" on public.deals;
drop policy if exists "Deals Delete Policy" on public.deals;

drop policy if exists "Enable read access for authenticated users" on public.deal_notes;
drop policy if exists "Enable insert for authenticated users only" on public.deal_notes;
drop policy if exists "Deal Notes Update Policy" on public.deal_notes;
drop policy if exists "Deal Notes Delete Policy" on public.deal_notes;

drop policy if exists "Enable read access for authenticated users" on public.sales;

drop policy if exists "Enable read access for authenticated users" on public.tags;
drop policy if exists "Enable insert for authenticated users only" on public.tags;
drop policy if exists "Enable update for authenticated users only" on public.tags;
drop policy if exists "Enable delete for authenticated users only" on public.tags;

drop policy if exists "Enable read access for authenticated users" on public.tasks;
drop policy if exists "Enable insert for authenticated users only" on public.tasks;
drop policy if exists "Task Update Policy" on public.tasks;
drop policy if exists "Task Delete Policy" on public.tasks;

drop policy if exists "Enable read for authenticated" on public.configuration;
drop policy if exists "Enable insert for admins" on public.configuration;
drop policy if exists "Enable update for admins" on public.configuration;

drop policy if exists "Enable access for authenticated users only" on public.favicons_excluded_domains;

-- Companies: Admin oder eigener sales_id
create policy "ewu_companies_select" on public.companies
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_companies_insert" on public.companies
  for insert to authenticated
  with check ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_companies_update" on public.companies
  for update to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()))
  with check ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_companies_delete" on public.companies
  for delete to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Contacts: Admin oder eigener sales_id
create policy "ewu_contacts_select" on public.contacts
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_contacts_insert" on public.contacts
  for insert to authenticated
  with check ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_contacts_update" on public.contacts
  for update to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()))
  with check ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_contacts_delete" on public.contacts
  for delete to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Contact Notes: Admin oder eigener sales_id + eigener Kontakt
create policy "ewu_contact_notes_select" on public.contact_notes
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_contact_notes_insert" on public.contact_notes
  for insert to authenticated
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.contacts c
        where c.id = contact_id and c.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_contact_notes_update" on public.contact_notes
  for update to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()))
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.contacts c
        where c.id = contact_id and c.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_contact_notes_delete" on public.contact_notes
  for delete to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Deals: Admin oder eigener sales_id
create policy "ewu_deals_select" on public.deals
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_deals_insert" on public.deals
  for insert to authenticated
  with check ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_deals_update" on public.deals
  for update to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()))
  with check ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_deals_delete" on public.deals
  for delete to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Deal Notes: Admin oder eigener sales_id + eigener Deal
create policy "ewu_deal_notes_select" on public.deal_notes
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_deal_notes_insert" on public.deal_notes
  for insert to authenticated
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.deals d
        where d.id = deal_id and d.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_deal_notes_update" on public.deal_notes
  for update to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()))
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.deals d
        where d.id = deal_id and d.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_deal_notes_delete" on public.deal_notes
  for delete to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Tasks: Admin oder eigener sales_id + eigener Kontakt
create policy "ewu_tasks_select" on public.tasks
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_tasks_insert" on public.tasks
  for insert to authenticated
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.contacts c
        where c.id = contact_id and c.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_tasks_update" on public.tasks
  for update to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()))
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.contacts c
        where c.id = contact_id and c.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_tasks_delete" on public.tasks
  for delete to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Sales: Freelancer sehen nur ihr eigenes aktives Profil, Admins sehen alle
create policy "ewu_sales_select" on public.sales
  for select to authenticated
  using (
    (select private.is_active_admin())
    or (user_id = (select auth.uid()) and disabled = false)
  );

-- Tags: aktive Benutzer dürfen lesen & anlegen, nur Admins ändern/löschen
create policy "ewu_tags_select" on public.tags
  for select to authenticated
  using ((select private.current_sales_id()) is not null);

create policy "ewu_tags_insert" on public.tags
  for insert to authenticated
  with check ((select private.current_sales_id()) is not null);

create policy "ewu_tags_update" on public.tags
  for update to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));

create policy "ewu_tags_delete" on public.tags
  for delete to authenticated
  using ((select private.is_active_admin()));

-- Configuration: aktive Benutzer lesen, nur Admins schreiben
create policy "ewu_configuration_select" on public.configuration
  for select to authenticated
  using ((select private.current_sales_id()) is not null);

create policy "ewu_configuration_insert" on public.configuration
  for insert to authenticated
  with check ((select private.is_active_admin()));

create policy "ewu_configuration_update" on public.configuration
  for update to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));

-- Favicons excluded domains: aktive Benutzer lesen, nur Admins schreiben
create policy "ewu_favicons_select" on public.favicons_excluded_domains
  for select to authenticated
  using ((select private.current_sales_id()) is not null);

create policy "ewu_favicons_write" on public.favicons_excluded_domains
  for all to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));

-- Suppliers (Lieferanten): Phase 1 sicher standardmäßig nur Admins/Backoffice
-- (Falls JW lesenden Zugriff für alle aktiven Benutzer freigibt, SELECT auf `(select private.current_sales_id()) is not null` öffnen)
create policy "ewu_suppliers_select" on public.suppliers
  for select to authenticated
  using ((select private.is_active_admin()));

create policy "ewu_suppliers_insert" on public.suppliers
  for insert to authenticated
  with check ((select private.is_active_admin()));

create policy "ewu_suppliers_update" on public.suppliers
  for update to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));

create policy "ewu_suppliers_delete" on public.suppliers
  for delete to authenticated
  using ((select private.is_active_admin()));

-- Deal Suppliers: Admin oder eigener Deal (nur lesbar/verknüpfbar wenn Deal sichtbar)
create policy "ewu_deal_suppliers_admin_all" on public.deal_suppliers
  for all to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));

-- Offers (Angebote): Admin oder eigener sales_id + eigener Deal
create policy "ewu_offers_select" on public.offers
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

create policy "ewu_offers_insert" on public.offers
  for insert to authenticated
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.deals d
        where d.id = deal_id and d.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_offers_update" on public.offers
  for update to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()))
  with check (
    (select private.is_active_admin())
    or (
      sales_id = (select private.current_sales_id())
      and exists (
        select 1 from public.deals d
        where d.id = deal_id and d.sales_id = (select private.current_sales_id())
      )
    )
  );

create policy "ewu_offers_delete" on public.offers
  for delete to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Email Sync Logs: nur lesend für Admin oder eigenen sales_id (Schreiben nur per service_role)
create policy "ewu_email_sync_logs_select" on public.email_sync_logs
  for select to authenticated
  using ((select private.is_active_admin()) or sales_id = (select private.current_sales_id()));

-- Email Sync Blocklist: nur Admins
create policy "ewu_email_sync_blocklist_admin" on public.email_sync_blocklist
  for all to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));

-- Email Sync Cursors: nur Admins lesend (Schreiben per service_role aus ImapFlow-Worker)
create policy "ewu_email_sync_cursors_admin_select" on public.email_sync_cursors
  for select to authenticated
  using ((select private.is_active_admin()));

-- ============================================================================
-- 7. Storage-Policies (`attachments` Bucket: privat + user-scoped)
-- ============================================================================

update storage.buckets
set public = false
where id = 'attachments';

drop policy if exists "Attachments 1mt4rzk_0" on storage.objects;
drop policy if exists "Attachments 1mt4rzk_1" on storage.objects;
drop policy if exists "Attachments 1mt4rzk_3" on storage.objects;

create policy "ewu_attachments_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attachments'
    and (
      (select private.is_active_admin())
      or (
        (select private.current_sales_id()) is not null
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    )
  );

create policy "ewu_attachments_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and (
      (select private.is_active_admin())
      or (
        (select private.current_sales_id()) is not null
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    )
  );

create policy "ewu_attachments_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'attachments'
    and (
      (select private.is_active_admin())
      or (
        (select private.current_sales_id()) is not null
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    )
  )
  with check (
    bucket_id = 'attachments'
    and (
      (select private.is_active_admin())
      or (
        (select private.current_sales_id()) is not null
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    )
  );

create policy "ewu_attachments_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (
      (select private.is_active_admin())
      or (
        (select private.current_sales_id()) is not null
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    )
  );

-- ============================================================================
-- 8. Explizite Grants (Principle of Least Privilege, keine anon-Schreibrechte)
-- ============================================================================

revoke all on table public.companies from anon;
revoke all on table public.contacts from anon;
revoke all on table public.contact_notes from anon;
revoke all on table public.deals from anon;
revoke all on table public.deal_notes from anon;
revoke all on table public.sales from anon;
revoke all on table public.tags from anon;
revoke all on table public.tasks from anon;
revoke all on table public.configuration from anon;
revoke all on table public.favicons_excluded_domains from anon;
revoke all on table public.activity_log from anon;
revoke all on table public.companies_summary from anon;
revoke all on table public.contacts_summary from anon;
grant select on table public.contacts_summary to authenticated, service_role;

grant select, insert, update, delete on table public.suppliers to authenticated, service_role;
grant usage, select on sequence public.suppliers_id_seq to authenticated, service_role;

grant select, insert, update, delete on table public.deal_suppliers to authenticated, service_role;
grant usage, select on sequence public.deal_suppliers_id_seq to authenticated, service_role;

grant select, insert, update, delete on table public.offers to authenticated, service_role;
grant usage, select on sequence public.offers_id_seq to authenticated, service_role;

grant select on table public.email_sync_logs to authenticated;
grant all on table public.email_sync_logs to service_role;
grant usage, select on sequence public.email_sync_logs_id_seq to service_role;

grant select, insert, update, delete on table public.email_sync_blocklist to authenticated, service_role;
grant usage, select on sequence public.email_sync_blocklist_id_seq to authenticated, service_role;

revoke all on table public.email_sync_cursors from anon;
grant select on table public.email_sync_cursors to authenticated;
grant all on table public.email_sync_cursors to service_role;
grant usage, select on sequence public.email_sync_cursors_id_seq to service_role;
