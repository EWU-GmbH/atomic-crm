-- EWU AtomicCRM RLS Verification Script
-- Ausführen im Supabase SQL Editor (oder psql) in einer ROLLBACK-Transaktion.
--
-- Prüft:
--   1. RLS ist auf allen 23 Tabellen in public aktiv (inkl. Mail-, Vault-Referenz-, Berater- und Einladungstabellen).
--   2. Storage-Bucket `attachments` ist privat (public = false).
--   3. Summary-Views nutzen security_invoker = on.
--   4. Offboarding-Funktion public.reassign_sales_records(bigint, bigint) existiert und behandelt Mail-Objekte.

begin;

-- 1. RLS auf allen 23 Tabellen in public prüfen
do $$
declare
  v_table text;
  v_rls boolean;
begin
  foreach v_table in array array[
    'cds_consultants',
    'companies',
    'configuration',
    'contact_notes',
    'contacts',
    'deal_notes',
    'deal_suppliers',
    'deals',
    'email_attachments',
    'email_messages',
    'email_sync_blocklist',
    'email_sync_cursors',
    'email_sync_logs',
    'favicons_excluded_domains',
    'mailbox_access',
    'mailbox_imap_credentials',
    'mailboxes',
    'offers',
    'sales',
    'suppliers',
    'tags',
    'tasks',
    'user_invitations'
  ] loop
    select relrowsecurity into v_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = v_table;

    if not coalesce(v_rls, false) then
      raise exception 'RLS ist auf public.% NICHT aktiviert!', v_table;
    end if;
  end loop;
end $$;

-- 2. Storage-Bucket `attachments` muss privat sein
do $$
declare
  v_public boolean;
begin
  select public into v_public from storage.buckets where id = 'attachments';
  if v_public is true then
    raise exception 'Bucket attachments darf nicht public=true sein!';
  end if;
end $$;

-- 3. Alle Summary-Views müssen security_invoker = on nutzen
do $$
declare
  v_view text;
  v_opts text[];
begin
  foreach v_view in array array['activity_log', 'companies_summary', 'contacts_summary'] loop
    select reloptions into v_opts
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = v_view;

    if v_opts is null or not ('security_invoker=on' = any(v_opts) or 'security_invoker=true' = any(v_opts)) then
      raise exception 'View public.% hat kein security_invoker=on!', v_view;
    end if;
  end loop;
end $$;

-- 4. Offboarding-Funktion muss Mail-Felder umweisen bzw. Mailbox-Zugriffe entziehen
do $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'reassign_sales_records'
    and pg_get_function_identity_arguments(p.oid) = 'p_from_sales_id bigint, p_to_sales_id bigint';

  if v_def is null then
    raise exception 'Funktion public.reassign_sales_records(bigint, bigint) fehlt!';
  end if;
  if position('public.email_messages' in v_def) = 0
     or position('public.mailboxes' in v_def) = 0
     or position('public.mailbox_access' in v_def) = 0 then
    raise exception 'public.reassign_sales_records deckt email_messages/mailboxes/mailbox_access noch nicht vollständig ab!';
  end if;
end $$;

rollback;
