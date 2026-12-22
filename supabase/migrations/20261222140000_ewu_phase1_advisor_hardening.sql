-- EWU AtomicCRM Phase-1 Advisor Hardening (22.12.2026)
-- Behebt Supabase Security- & Performance-Advisor-Funde:
--   1. Trigger-Funktionen mit SECURITY DEFINER nicht über PostgREST für anon/authenticated ausführbar lassen
--   2. public.is_admin() nicht für anon ausführbar lassen
--   3. Doppelte SELECT-Policy auf favicons_excluded_domains beseitigen
--   4. Fehlende FK-Indizes auf email_sync_logs ergänzen

revoke execute on function public.cleanup_note_attachments() from public, anon, authenticated;
revoke execute on function public.handle_contact_note_created_or_updated() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_update_user() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

drop policy if exists "ewu_favicons_write" on public.favicons_excluded_domains;
create policy "ewu_favicons_insert" on public.favicons_excluded_domains
  for insert to authenticated
  with check ((select private.is_active_admin()));
create policy "ewu_favicons_update" on public.favicons_excluded_domains
  for update to authenticated
  using ((select private.is_active_admin()))
  with check ((select private.is_active_admin()));
create policy "ewu_favicons_delete" on public.favicons_excluded_domains
  for delete to authenticated
  using ((select private.is_active_admin()));

create index if not exists email_sync_logs_matched_deal_id_idx
  on public.email_sync_logs using btree (matched_deal_id)
  where matched_deal_id is not null;

create index if not exists email_sync_logs_contact_note_id_idx
  on public.email_sync_logs using btree (contact_note_id)
  where contact_note_id is not null;
