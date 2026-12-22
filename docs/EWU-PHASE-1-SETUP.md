# EWU AtomicCRM: Phase-1 Setup & Betrieb

Stand: 22.12.2026
Repository: `EWU-GmbH/atomic-crm` (EWU-Fork von `marmelab/atomic-crm`)

## 1. Enthaltene Phase-1-Bausteine (Branch `feat/ewu-phase1-foundation`)

1. **Datenbank & Freelancer-Isolation (`supabase/migrations/20261222120000_ewu_phase1_foundation.sql`):**
   - Private RLS-Helfer (`private.current_sales_id()`, `private.is_active_admin()`), `security_invoker = on` auf allen Summary-Views.
   - Strikte Trennung nach `sales_id` für `companies`, `contacts`, `contact_notes`, `deals`, `deal_notes`, `tasks`, `offers` (inkl. Eltern-Besitzprüfung bei Notizen/Aufgaben/Angeboten).
   - `sales`: Freelancer sehen nur das eigene Profil; `disabled = true` sperrt sofort alle RLS-Zugriffe.
   - Offboarding: `users`-Edge-Function widerruft aktive Sessions (`signOut(..., "global")`), Admin-RPC `public.reassign_sales_records(from_id, to_id)` übergibt Bestandsdaten.
   - Storage-Bucket `attachments` ist privat (`public = false`) mit User-Prefix-Policies (`<auth.uid()>/<uuid>.<ext>`) und signierten Download-URLs.
2. **Deutsche UI & Export-Schutz:**
   - Standard-Sprache `de` (Deutsch), Währung `EUR`, deutsche Pipeline-Phasen und reduzierte Formulare (ohne US-Felder).
   - Bulk-Export (CSV/JSON) über `canAccess` (`action: "export"`) für Freelancer deaktiviert.
3. **EWU-Pflichtfelder & CDS-Übergabe (`supabase/functions/cds_handoff`):**
   - Pflichtfelder am Deal: `geschaeftstyp`, `durchfuehrungsform`, `lead_quelle`, `rechnungstraeger`, `consultant_id`.
   - Idempotente Übergabe ab Phase `won` (inkl. Dry-Run-Validierung solange `CDS_HANDOFF_WEBHOOK_URL` noch nicht gesetzt ist).
4. **Zentrale Lieferantenverwaltung (`public.suppliers`, `public.deal_suppliers`):**
   - Phase-1-Standard: Admin-only über RLS und UI (`<CanAccess resource="suppliers">`).
5. **Angebotsvorlagen (`public.offers` & `OfferBuilderDialog`):**
   - Positionsangebot und Konzeptangebot (orientiert an den SharePoint-Vorlagen unter `GFerweitert/Freigegebene Dokumente/freie Angebote/Vorlagen`: Deckblatt, Anschreiben, Konzeption, Tagesablauf, Kurzprofil) mit Rechnungsträger-Umschaltung (`EWU GmbH` vs. `EWU Dr. Wallberg & Partner GmbH / Karriere.Haus`) und Druck-/PDF-Export.
6. **LinkedIn-Import (`LinkedInImportDialog`):**
   - Schnellerfassung aus der Kontaktliste mit Duplikatprüfung auf `linkedin_url`, Firmenzuordnung, `lead_quelle` und automatischer Erstnotiz.
7. **Automatischer IMAP-Mail-Sync (`supabase/functions/imap_sync`):**
   - Ablösung des Postmark-BCC-Zwangs; Deduplizierung über `Message-ID` (`email_sync_logs`), Blocklist (`email_sync_blocklist`) und strikte Zuordnung im `sales_id`-Scope des Postfach-Inhabers.

## 2. Inbetriebnahme nach Freigabe durch JW

1. **Supabase-Projekt in Frankfurt (`eu-central-1`) anlegen** (Organisation `EWU GmbH`, strikt getrennt vom AVGS-CDS).
2. **Migrationen einspielen:** `npx supabase db push` + Prüfung mit `supabase/tests/ewu_rls_isolation_test.sql` und Supabase Security Advisors.
3. **Edge Functions deployen & Secrets setzen:**
   - `IMAP_SYNC_SHARED_SECRET` (für `imap_sync`)
   - `CDS_HANDOFF_WEBHOOK_URL` und `CDS_HANDOFF_API_KEY` (für `cds_handoff`)
4. **Frontend-Hosting (z. B. Railway):** `VITE_SUPABASE_URL` und `VITE_SB_PUBLISHABLE_KEY` setzen, Build via `npm run build` + `node scripts/renderRuntimeConfig.ts dist/config.js`.
