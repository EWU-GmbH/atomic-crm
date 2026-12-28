-- EWU AtomicCRM: Vault-geschützte IMAP-Zugangsdaten pro Postfach + Unternehmens-Zuordnung
-- Stand: 28.12.2026
-- 1. public.mailbox_imap_credentials speichert pro Postfach nur die Referenz (vault_secret_id)
--    auf vault.secrets; Klartext liegt niemals in public. Zugriff strikt nur service_role.
-- 2. public.email_messages erhält matched_company_id + partiellen FK-Index.
-- 3. cottbus@ewu-web.de wird als gemeinsames Standortpostfach (is_shared = true) markiert.
-- 4. Interne Fehlzuordnung auf Dummy-Kontakt Karl Muster (info@ewu-web.de) wird bereinigt.
-- 5. Fehlende offizielle Unternehmens-Websites (Impressum-verifiziert) werden ergänzt.

create table if not exists public.mailbox_imap_credentials (
  mailbox_id bigint primary key references public.mailboxes(id) on delete cascade,
  imap_username text not null,
  vault_secret_id uuid not null,
  imap_host text not null default 'server.ewu.email',
  imap_port integer not null default 993,
  updated_at timestamptz not null default now()
);

alter table public.mailbox_imap_credentials enable row level security;

revoke all on table public.mailbox_imap_credentials from public, anon, authenticated;
grant all on table public.mailbox_imap_credentials to service_role;

create or replace function public.upsert_mailbox_imap_credential(
  p_mailbox_id bigint,
  p_imap_username text,
  p_imap_password text,
  p_imap_host text default 'server.ewu.email',
  p_imap_port integer default 993
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret_name text := 'imap_mailbox_' || p_mailbox_id::text;
  v_secret_id uuid;
begin
  if p_mailbox_id is null or coalesce(trim(p_imap_username), '') = '' or coalesce(p_imap_password, '') = '' then
    raise exception 'mailbox_id, imap_username und imap_password sind Pflichtfelder';
  end if;

  select c.vault_secret_id
    into v_secret_id
    from public.mailbox_imap_credentials c
   where c.mailbox_id = p_mailbox_id;

  if v_secret_id is null then
    select s.id
      into v_secret_id
      from vault.secrets s
     where s.name = v_secret_name
     limit 1;
  end if;

  if v_secret_id is not null then
    perform vault.update_secret(
      v_secret_id,
      p_imap_password,
      v_secret_name,
      'IMAP credential for mailbox ' || p_mailbox_id::text,
      null
    );
  else
    v_secret_id := vault.create_secret(
      p_imap_password,
      v_secret_name,
      'IMAP credential for mailbox ' || p_mailbox_id::text,
      null
    );
  end if;

  insert into public.mailbox_imap_credentials (
    mailbox_id,
    imap_username,
    vault_secret_id,
    imap_host,
    imap_port,
    updated_at
  )
  values (
    p_mailbox_id,
    trim(p_imap_username),
    v_secret_id,
    coalesce(nullif(trim(p_imap_host), ''), 'server.ewu.email'),
    coalesce(p_imap_port, 993),
    now()
  )
  on conflict (mailbox_id) do update
    set imap_username = excluded.imap_username,
        vault_secret_id = excluded.vault_secret_id,
        imap_host = excluded.imap_host,
        imap_port = excluded.imap_port,
        updated_at = now();
end;
$$;

revoke all on function public.upsert_mailbox_imap_credential(bigint, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.upsert_mailbox_imap_credential(bigint, text, text, text, integer) to service_role;

create or replace function public.get_active_imap_mailboxes_with_credentials()
returns table (
  id bigint,
  email_address text,
  imap_username text,
  imap_password text,
  imap_host text,
  imap_port integer,
  initial_lookback_days integer,
  consecutive_sync_failures integer,
  sync_cursor jsonb
)
language sql
security definer
set search_path = ''
as $$
  select
    m.id,
    m.email_address::text,
    coalesce(c.imap_username, m.email_address::text) as imap_username,
    ds.decrypted_secret as imap_password,
    coalesce(c.imap_host, 'server.ewu.email') as imap_host,
    coalesce(c.imap_port, 993) as imap_port,
    m.initial_lookback_days,
    m.consecutive_sync_failures,
    m.sync_cursor
  from public.mailboxes m
  left join public.mailbox_imap_credentials c on c.mailbox_id = m.id
  left join vault.decrypted_secrets ds on ds.id = c.vault_secret_id
  where m.provider = 'imap'
    and m.status = 'active'
    and m.sync_runtime = 'railway_imap'
  order by m.email_address asc;
$$;

revoke all on function public.get_active_imap_mailboxes_with_credentials() from public, anon, authenticated;
grant execute on function public.get_active_imap_mailboxes_with_credentials() to service_role;

alter table public.email_messages
  add column if not exists matched_company_id bigint references public.companies(id) on delete set null;

create index if not exists email_messages_matched_company_id_idx
  on public.email_messages (matched_company_id)
  where matched_company_id is not null;

update public.mailboxes
   set is_shared = true,
       updated_at = now()
 where lower(email_address::text) = 'cottbus@ewu-web.de';

delete from public.contact_notes
 where id = 3
   and contact_id = 3;

update public.email_messages
   set match_status = 'unmatched',
       matched_by = 'internal_domain_excluded',
       matched_contact_id = null,
       contact_note_id = null
 where matched_contact_id = 3
   and lower(from_email::text) = 'info@ewu-web.de';

update public.email_sync_logs
   set status = 'unmatched',
       matched_contact_id = null,
       contact_note_id = null,
       error_message = 'internal_domain_excluded'
 where matched_contact_id = 3
   and lower(from_email) = 'info@ewu-web.de';

with verified_websites(company_id, website_url) as (
  values
    (17::bigint, 'https://engagementstiftung-sachsen.de'),
    (18::bigint, 'https://www.tubs.de'),
    (23::bigint, 'https://lsbg.hamburg.de'),
    (24::bigint, 'https://www.primobius.com'),
    (33::bigint, 'https://www.zefas.sachsen.de'),
    (34::bigint, 'https://www.invia-koeln.de'),
    (35::bigint, 'https://www.hm.com'),
    (36::bigint, 'https://www.abizubi.de'),
    (38::bigint, 'https://www.cdc.de'),
    (39::bigint, 'https://www.awo-main-taunus.de'),
    (40::bigint, 'https://www.cultus-dresden.de'),
    (41::bigint, 'https://www.asb-koeln.de'),
    (42::bigint, 'https://www.htwk-leipzig.de'),
    (43::bigint, 'https://www.tu-ilmenau.de'),
    (44::bigint, 'https://www.canda.com'),
    (47::bigint, 'https://www.wisag.de'),
    (49::bigint, 'https://www.lsgskyschefs.com'),
    (50::bigint, 'https://www.galeria.de'),
    (51::bigint, 'https://www.bzi-bundesintegrationsrat.de')
)
update public.companies c
   set website = vw.website_url
  from verified_websites vw
 where c.id = vw.company_id
   and (c.website is null or trim(c.website) = '');
