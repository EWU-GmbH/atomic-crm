-- RLS-Isolationstest für das CDS-Mail-Konzept (manuell nach Migration ausführen)
-- Prüft:
--   1. Freelancer A sieht nur eigene Postfächer und eigene zugeordnete Mails/Anhänge
--   2. Unzugeordnete (sales_id is null) und fremde Mails sind für Freelancer unsichtbar
--   3. Deaktivierte Nutzer sehen 0 Zeilen
--   4. Admins sehen alle Zeilen
-- Alles läuft in einer Transaktion mit ROLLBACK am Ende.

begin;

do $$
declare
  v_admin_uid uuid := gen_random_uuid();
  v_sales_a_uid uuid := gen_random_uuid();
  v_sales_b_uid uuid := gen_random_uuid();
  v_admin_id bigint;
  v_sales_a_id bigint;
  v_sales_b_id bigint;
  v_mb_a_id bigint;
  v_mb_b_id bigint;
  v_msg_a_id bigint;
  v_msg_b_id bigint;
  v_msg_unmatched_id bigint;
  v_count int;
begin
  insert into public.sales (first_name, last_name, email, user_id, administrator, disabled)
  values ('Test', 'Admin', 'mail-rls-admin@example.invalid', v_admin_uid, true, false)
  returning id into v_admin_id;

  insert into public.sales (first_name, last_name, email, user_id, administrator, disabled)
  values ('Test', 'FreelancerA', 'mail-rls-a@example.invalid', v_sales_a_uid, false, false)
  returning id into v_sales_a_id;

  insert into public.sales (first_name, last_name, email, user_id, administrator, disabled)
  values ('Test', 'FreelancerB', 'mail-rls-b@example.invalid', v_sales_b_uid, false, false)
  returning id into v_sales_b_id;

  insert into public.mailboxes (email_address, provider, sync_runtime, status, owner_sales_id)
  values ('a@example.invalid', 'imap', 'railway_imap', 'paused', v_sales_a_id)
  returning id into v_mb_a_id;

  insert into public.mailboxes (email_address, provider, sync_runtime, status, owner_sales_id)
  values ('b@example.invalid', 'imap', 'railway_imap', 'paused', v_sales_b_id)
  returning id into v_mb_b_id;

  insert into public.email_messages (
    mailbox_id, mailbox, provider_message_id, from_email, subject, received_at, sales_id, match_status
  ) values (
    v_mb_a_id, 'a@example.invalid', 'msg-a', 'kunde-a@example.invalid', 'Mail A', now(), v_sales_a_id, 'matched'
  ) returning id into v_msg_a_id;

  insert into public.email_messages (
    mailbox_id, mailbox, provider_message_id, from_email, subject, received_at, sales_id, match_status
  ) values (
    v_mb_b_id, 'b@example.invalid', 'msg-b', 'kunde-b@example.invalid', 'Mail B', now(), v_sales_b_id, 'matched'
  ) returning id into v_msg_b_id;

  insert into public.email_messages (
    mailbox_id, mailbox, provider_message_id, from_email, subject, received_at, sales_id, match_status
  ) values (
    v_mb_b_id, 'b@example.invalid', 'msg-u', 'unbekannt@example.invalid', 'Unmatched', now(), null, 'unmatched'
  ) returning id into v_msg_unmatched_id;

  insert into public.email_attachments (email_message_id, filename, storage_path)
  values
    (v_msg_a_id, 'a.pdf', 'mail/a.pdf'),
    (v_msg_b_id, 'b.pdf', 'mail/b.pdf');

  -- Simulate Freelancer A
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_sales_a_uid::text, true);

  select count(*) into v_count from public.mailboxes where id in (v_mb_a_id, v_mb_b_id);
  if v_count <> 1 then
    raise exception 'Freelancer A should see 1 mailbox, got %', v_count;
  end if;

  select count(*) into v_count from public.email_messages where id in (v_msg_a_id, v_msg_b_id, v_msg_unmatched_id);
  if v_count <> 1 then
    raise exception 'Freelancer A should see 1 email_message, got %', v_count;
  end if;

  select count(*) into v_count from public.email_attachments where email_message_id in (v_msg_a_id, v_msg_b_id);
  if v_count <> 1 then
    raise exception 'Freelancer A should see 1 email_attachment, got %', v_count;
  end if;

  -- Simulate Admin
  perform set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  select count(*) into v_count from public.email_messages where id in (v_msg_a_id, v_msg_b_id, v_msg_unmatched_id);
  if v_count <> 3 then
    raise exception 'Admin should see 3 email_messages, got %', v_count;
  end if;

  -- Simulate disabled Freelancer A
  perform set_config('role', 'postgres', true);
  update public.sales set disabled = true where id = v_sales_a_id;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_sales_a_uid::text, true);

  select count(*) into v_count from public.email_messages where id in (v_msg_a_id, v_msg_b_id, v_msg_unmatched_id);
  if v_count <> 0 then
    raise exception 'Disabled Freelancer A should see 0 email_messages, got %', v_count;
  end if;
end;
$$;

rollback;
