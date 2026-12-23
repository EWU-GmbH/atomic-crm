# AtomicCRM Mail-Sync-Worker (`@ewu-web.de` Mailcheap IMAPS)

Streng rein lesender Node.js-Worker (`ImapFlow` + `mailparser`) nach dem Muster von `EWU-GmbH/consult-report-hub/mail-sync-railway`.

## Sicherheits- und Schutzregeln
- Rein lesend: `getMailboxLock(folder, { readOnly: true })` und `BODY.PEEK[]` (`source: true`). Kein `\Seen`, kein Verschieben, kein Löschen.
- Fehlerbehandlung gemäß CDS PR #1587: `client.on('error')` **vor** `client.connect()`, `close()` statt `logout()` bei Fehler, `ETIMEOUT` als `transient_network`.
- Historien-Schutz beim Erstlauf: `MAIL_SYNC_INITIAL_LOOKBACK_DAYS=0` (Standard, Cursor auf `uidNext - 1`). Optional `1..90` Tage per IMAP `SEARCH SINCE`.
- Ausschluss-Schutz: `MAIL_SYNC_EXCLUDED_DOMAINS` (Standard `businesswisser.de`) und optional `MAIL_SYNC_EXCLUDED_ADDRESSES`.
- Automatische Ordnererkennung: `INBOX` plus alle auswählbaren `\Sent`-Ordner (`Sent`, `Gesendet`, `INBOX.Sent`, `INBOX.Gesendete Elemente` usw.).

## Login-Format Mailcheap (bestätigt durch Mail-Admin, 23.12.2026)
- Server: `server.ewu.email:993` (IMAPS, `secure: true`)
- Login: **vollständige Postfachadresse als `user`** und **aktuelles Masterpasswort als `pass`** (kein Dovecot `user*masteruser`-Suffix).

## Zwei Betriebsmodi
1. **Standard (`MAIL_SYNC_USE_DB_MAILBOXES=false`, abwärtskompatibel):** liest Konten aus `MAIL_SYNC_ACCOUNTS_JSON`.
2. **CDS-Mail-Konzept (`MAIL_SYNC_USE_DB_MAILBOXES=true`):** liest alle aktiven Zeilen aus `public.mailboxes` (`provider='imap'`, `status='active'`, `sync_runtime='railway_imap'`) und verbindet sie mit `MAILCHEAP_IMAP_MASTER_PASS`. Einträge in `MAIL_SYNC_ACCOUNTS_JSON` dienen optional als Override.

## Microsoft 365 (`@karriere.haus`)
Läuft getrennt über die Edge Function `supabase/functions/m365_graph_sync/` (`provider='m365_graph'`, `sync_runtime='edge_graph'`).
Vor dem Aktivieren weiterer `@karriere.haus`-Postfächer über `info@karriere.haus` hinaus muss die Azure-App-Richtlinie per Exchange Online PowerShell (`Get-ApplicationAccessPolicy`) geprüft werden.

## Healthcheck
`GET :3001/health` liefert JSON mit `status`, `dry_run`, `use_db_mailboxes`, `master_password_configured`, `configured_accounts` und den letzten Postfach-Zusammenfassungen.

## Lokale Prüfung
```bash
npm run check
```
