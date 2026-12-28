-- Test für RLS & Constraints von public.cds_consultants (Rollbacks am Ende)
begin;

-- Setup: Admin, aktiver Freelancer, deaktivierter Freelancer
insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-00000000a001', 'admin-test@ewu-web.de'),
  ('00000000-0000-0000-0000-00000000a002', 'freelancer-test@ewu-web.de'),
  ('00000000-0000-0000-0000-00000000a003', 'disabled-test@ewu-web.de')
on conflict (id) do nothing;

insert into public.sales (first_name, last_name, email, user_id, administrator, disabled)
values
  ('Admin', 'Test', 'admin-test@ewu-web.de', '00000000-0000-0000-0000-00000000a001', true, false),
  ('Frei', 'Test', 'freelancer-test@ewu-web.de', '00000000-0000-0000-0000-00000000a002', false, false),
  ('Aus', 'Test', 'disabled-test@ewu-web.de', '00000000-0000-0000-0000-00000000a003', false, true)
on conflict (user_id) do nothing;

-- 1. Admin darf AVGS- und reine Selbstzahler-Berater (ohne cds_profile_id) anlegen
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}';

insert into public.cds_consultants (full_name, short_code, cds_profile_id, does_avgs, does_selbstzahler, does_b2b)
values
  ('Anna AVGS', 'AA', '11111111-1111-1111-1111-111111111111', true, true, false),
  ('Bernd Selbstzahler', 'BS', null, false, true, false);

do $$
begin
  if (select count(*) from public.cds_consultants where full_name in ('Anna AVGS', 'Bernd Selbstzahler')) <> 2 then
    raise exception 'Admin konnte Berater nicht vollständig anlegen/lesen';
  end if;
end $$;

-- 2. Constraint: Berater ohne jeden Angebotsbereich wird abgelehnt
do $$
begin
  begin
    insert into public.cds_consultants (full_name, does_avgs, does_selbstzahler, does_b2b)
    values ('Ohne Bereich', false, false, false);
    raise exception 'Scope-Constraint hat nicht gegriffen';
  exception when check_violation then
    null;
  end;
end $$;

-- 3. Aktiver Freelancer darf lesen, aber nicht schreiben
set local "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-00000000a002","role":"authenticated"}';

do $$
begin
  if (select count(*) from public.cds_consultants where full_name in ('Anna AVGS', 'Bernd Selbstzahler')) <> 2 then
    raise exception 'Aktiver Freelancer sollte Berater für die Deal-Auswahl sehen';
  end if;

  begin
    insert into public.cds_consultants (full_name, does_selbstzahler)
    values ('Unbefugt', true);
    raise exception 'Freelancer konnte unerlaubt Berater anlegen';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- 4. Deaktivierter Freelancer darf nichts lesen
set local "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-00000000a003","role":"authenticated"}';

do $$
begin
  if (select count(*) from public.cds_consultants) <> 0 then
    raise exception 'Deaktivierter Freelancer darf keine Berater sehen';
  end if;
end $$;

rollback;
