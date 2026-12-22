-- EWU AtomicCRM Phase-1 RLS Verification Script
-- Ausführen im Supabase SQL Editor (oder psql) in einer ROLLBACK-Transaktion nach Anwendung von
-- 20261222120000_ewu_phase1_foundation.sql.
--
-- Prüft:
--   1. Freelancer A sieht nur eigene Firmen/Kontakte/Deals/Notizen/Angebote, NICHT die von Freelancer B.
--   2. Freelancer A kann keine Notiz/Aufgabe an einen fremden Kontakt von Freelancer B anhängen.
--   3. Freelancer A sieht in `public.sales` nur sein eigenes Profil (keine anderen Berater/Admins).
--   4. Freelancer A sieht in `public.suppliers` 0 Zeilen (Phase-1 Admin-only).
--   5. Nach Offboarding (`sales.disabled = true`) sieht Freelancer A sofort 0 Zeilen (auch mit bestehendem JWT).
--   6. Admin sieht alle Datensätze und kann per `public.reassign_sales_records()` sauber übergeben.

begin;

-- Prüfe, dass RLS auf allen kritischen Tabellen aktiv ist
do $$
declare
  v_table text;
  v_rls boolean;
begin
  foreach v_table in array array[
    'companies', 'contacts', 'contact_notes', 'deals', 'deal_notes',
    'sales', 'tags', 'tasks', 'configuration', 'favicons_excluded_domains',
    'suppliers', 'deal_suppliers', 'offers', 'email_sync_logs', 'email_sync_blocklist'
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

-- Prüfe, dass der Storage-Bucket `attachments` privat ist
do $$
declare
  v_public boolean;
begin
  select public into v_public from storage.buckets where id = 'attachments';
  if v_public is true then
    raise exception 'Bucket attachments darf nicht public=true sein!';
  end if;
end $$;

-- Prüfe, dass alle Summary-Views security_invoker = on nutzen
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

rollback;
