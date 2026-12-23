# AtomicCRM Mail-Sync Worker (ImapFlow, rein lesend)

Dieser Worker synchronisiert freigegebene `@ewu-web.de`-Postfächer bei Mailcheap (`server.ewu.email:993`, IMAPS) rein lesend an die Supabase Edge Function `imap_sync` von AtomicCRM.

## Architekturelle Leitplanken (Abstimmung mit Mail-Admin, 22.12.2026)

1. **Kein Schreibzugriff auf Postfächer:**
   - Ordner werden mit `getMailboxLock(folder, { readOnly: true })` geöffnet.
   - Nachrichten werden ausschließlich per `BODY.PEEK[]` (`source: true` bei Read-Only-Lock) gelesen.
   - Es wird kein `\Seen`-Flag gesetzt, nichts verschoben und nichts gelöscht.
2. **Prozessstabilität nach CDS-Fix PR #1587 (15.12.2026):**
   - `client.on('error', ...)` wird zwingend **vor** `await client.connect()` registriert, damit ein `ETIMEOUT` keinen unbehandelten EventEmitter-Absturz auslöst.
   - Im Fehlerfall wird `client.close()` statt `client.logout()` aufgerufen.
   - `ETIMEOUT`/`ETIMEDOUT`/`ECONNRESET`/`EPIPE` werden als `transient_network` klassifiziert; der UID-Cursor bleibt erhalten und alle übrigen Postfächer laufen weiter.
3. **Historien-Schutz beim Erstlauf (`MAIL_SYNC_INITIAL_LOOKBACK_DAYS`):**
   - Standard ist `0` (ab Aktivierung): Für noch nicht initialisierte Ordner setzt der Worker den Cursor auf `uidNext - 1`, sodass kein jahrealtes Postfacharchiv importiert wird.
   - Mit einem Wert `1..90` (z. B. `7`) liest der Worker beim Erstlauf nur Mails ab diesem Stichtag (`SEARCH SINCE` / `SENT SINCE`).
4. **Automatische Mailcheap-Ordnererkennung:**
   - Ohne `folders`-Angabe pro Postfach erkennt der Worker `INBOX` und automatisch alle auswählbaren `\Sent`-Ordner (`Sent`, `Sent Items`, `Gesendet`, `INBOX.Sent` usw.).
5. **Trennung EWU vs. Karriere.Haus:**
   - `@ewu-web.de` läuft über Mailcheap (`server.ewu.email:993`, IMAPS) mit diesem Worker.
   - `@karriere.haus` (z. B. `info@karriere.haus`, `jw@karriere.haus`) liegt bei Microsoft 365 und wird **nicht** über Mailcheap-IMAP, sondern separat über Microsoft Graph/M365 angebunden.
6. **Freigabepflicht:**
   - Kein Postfach wird ohne ausdrückliche Freigabe durch JW eingebunden. Zugangsdaten liegen ausschließlich als Railway-Secrets (`MAIL_SYNC_ACCOUNTS_JSON`) und niemals im Repository.

## Betrieb auf Railway

- **Root Directory im Railway-Service (`atomic-crm-mail-sync`):** `mail-sync-worker`
- **Healthcheck:** `GET /health` auf Port `3001` (`PORT`), liefert JSON-Status ohne Zugangsdaten oder E-Mail-Inhalte.
- **Dry-Run für gefahrlosen Ersttest:** `MAIL_SYNC_DRY_RUN=true` oder `node src/index.mjs --once --dry-run` (verbindet rein lesend, prüft Ordner und UID-Bereiche, schreibt keine Cursor und keine CRM-Notizen).
- **Geteilte Postfächer (z. B. `info@ewu-web.de` oder `vertrieb@ewu-web.de`):** Zusätzlich in den Supabase-Secrets der Edge Function `imap_sync` über `IMAP_SHARED_MAILBOXES=info@ewu-web.de,vertrieb@ewu-web.de` freischalten.

## Umgebungsvariablen

Siehe `.env.example` in diesem Verzeichnis.
