-- EWU AtomicCRM: Extend offboarding reassignment to cover mail ownership and mailbox access.
-- Reassigns companies, contacts, deals, tasks, contact_notes, deal_notes, offers,
-- email_messages.sales_id, and mailboxes.owner_sales_id to an active target sales user,
-- and revokes all mailbox_access grants for the departing sales user.

create or replace function public.reassign_sales_records(
  p_from_sales_id bigint,
  p_to_sales_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_companies int := 0;
  v_contacts int := 0;
  v_deals int := 0;
  v_tasks int := 0;
  v_contact_notes int := 0;
  v_deal_notes int := 0;
  v_offers int := 0;
  v_email_messages int := 0;
  v_mailboxes int := 0;
  v_mailbox_access_revoked int := 0;
begin
  if not private.is_active_admin() then
    raise exception 'Nur Administratoren dürfen Datensätze neu zuweisen';
  end if;

  if p_from_sales_id is null or p_to_sales_id is null or p_from_sales_id = p_to_sales_id then
    raise exception 'Ungültige sales_id-Parameter für die Neuzuweisung';
  end if;

  if not exists (
    select 1 from public.sales where id = p_to_sales_id and disabled = false
  ) then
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

  update public.email_messages set sales_id = p_to_sales_id where sales_id = p_from_sales_id;
  get diagnostics v_email_messages = row_count;

  update public.mailboxes set owner_sales_id = p_to_sales_id where owner_sales_id = p_from_sales_id;
  get diagnostics v_mailboxes = row_count;

  delete from public.mailbox_access where sales_id = p_from_sales_id;
  get diagnostics v_mailbox_access_revoked = row_count;

  return jsonb_build_object(
    'companies', v_companies,
    'contacts', v_contacts,
    'deals', v_deals,
    'tasks', v_tasks,
    'contact_notes', v_contact_notes,
    'deal_notes', v_deal_notes,
    'offers', v_offers,
    'email_messages', v_email_messages,
    'mailboxes', v_mailboxes,
    'mailbox_access_revoked', v_mailbox_access_revoked
  );
end;
$function$;

revoke execute on function public.reassign_sales_records(bigint, bigint) from public, anon;
grant execute on function public.reassign_sales_records(bigint, bigint) to authenticated;
