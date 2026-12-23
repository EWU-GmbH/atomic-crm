-- EWU AtomicCRM: Disable automatic external Gravatar / domain favicon lookups for contacts.
-- Contacts use calm deterministic initials avatars in the UI (see src/components/atomic-crm/contacts/Avatar.tsx).
-- Explicit user-uploaded contact photos remain unaffected.
-- Company favicons (handle_company_saved) remain unaffected.

CREATE OR REPLACE FUNCTION public.handle_contact_saved()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
    return new;
end;
$function$;

-- Clear existing auto-fetched favicon/gravatar URLs on contacts so initials are used cleanly.
UPDATE public.contacts
SET avatar = NULL
WHERE avatar->>'src' ~* '^https?://([^/]+/favicon\.ico(\?.*)?$|favicon\.show/|(www\.)?gravatar\.com/avatar/)';
