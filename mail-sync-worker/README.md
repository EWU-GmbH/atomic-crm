# AtomicCRM Mail-Sync Worker (ImapFlow, rein lesend)

Dieser Worker synchronisiert freigegebene `@ewu-web.de`-Postfächer bei Mailcheap (`server.ewu.email:993`, IMAPS) rein lesend an die Supabase Edge Function `imap_sync` von AtomicCRM.

## Architekturelle Leitplanken (Abstimmung mit Mail-Admin, 22.12.2026)

1. **Kein Schreibzugriff auf Postfächer:**
   - Ordner werden mit `mailboxOpen(folder, { readOnly: true })` geöffnet.
   - Nachrichten werden ausschließlich per `BODY.PEEK[]` (`source: true` bei Read-Only-Open) gelesen.
   - Es wird kein `\Seen`-Flag gesetzt, nichts verschoben und nichts gelöscht.
2. **Prozessstabilität nach CDS-Fix PR #1587 (15.12.2026):**
   - `client.on('error', ...)` wird zwingend **vor** `await client.connect()` registriert, damit ein `ETIMEOUT` keinen unbehandelten EventEmitter-Absturz auslöst.
   - Im Fehlerfall wird `client.close()` statt `client.logout()` aufgerufen.
   - `ETIMEOUT`/`ETIMEDOUT`/`ECONNRESET`/`EPIPE` werden als `transient_network` klassifiziert; der UID-Cursor bleibt erhalten und alle übrigen Postfächer laufen weiter.
3. **Trennung EWU vs. Karriere.Haus:**
   - `@ewu-web.de` läuft über Mailcheap (`server.ewu.email:993`, IMAPS) mit diesem Worker.
   - `@karriere.haus` (z. B. `info@karriere.haus`, `jw@karriere.haus`) liegt bei Microsoft 365 und wird **nicht** über Mailcheap-IMAP, sondern später separat über Microsoft Graph/M365 angebunden.
4. **Freigabepflicht:**
   - Kein Postfach wird ohne ausdrückliche Freigabe durch JW eingebunden. Zugangsdaten werden ausschließlich über Railway-Secrets (`MAIL_SYNC_ACCOUNTS_JSON`) bereitgestellt und niemals ins Repository eingecheckt.

## Umgebungsvariablen (Railway)

- `ATOMIC_CRM_IMAP_SYNC_URL`: `https://<project-ref>.supabase.co/functions/v1/imap_sync`
- `IMAP_SYNC_SHARED_SECRET`: Shared Bearer Token für `imap_sync`
- `SUPABASE_URL`: `https://<project-ref>.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY`: Service-Role-Key für `public.email_sync_cursors`
- `MAIL_SYNC_POLL_INTERVAL_MS`: Optional, Default `120000` (2 Minuten)
- `MAIL_SYNC_ACCOUNTS_JSON`: JSON-Array der freigegebenen Postfächer:

```json
[
  {
    "mailbox": "vertrieb@ewu-web.de",
    "host": "server.ewu.email",
    "port": 993,
    "secure": true,
    "user": "vertrieb@ewu-web.de",
    "pass": "<aus Railway Secret>",
    "folders": [
      { "name": "INBOX", "direction": "inbound" },
      { "name": "Sent", "direction": "outbound" }
    ]
  }
]
```
