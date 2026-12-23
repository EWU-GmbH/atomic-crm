import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Mail,
  Plus,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useCanAccess, useNotify } from "ra-core";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getSupabaseClient } from "../providers/supabase/supabase";
import type { EmailMessageRecord, MailboxRecord } from "../types";

const formatDateTime = (value?: string | null) => {
  if (!value) return "Noch nie";
  try {
    return new Date(value).toLocaleString("de-DE", {
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return value;
  }
};

const STATUS_BADGE: Record<
  MailboxRecord["status"],
  { label: string; className: string }
> = {
  active: {
    label: "Aktiv",
    className:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  paused: {
    label: "Pausiert",
    className:
      "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  },
  error: {
    label: "Fehler",
    className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  },
};

const MATCH_BADGE: Record<
  EmailMessageRecord["match_status"],
  { label: string; className: string }
> = {
  matched: {
    label: "Zugeordnet",
    className:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  unmatched: {
    label: "Offen",
    className:
      "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  },
  blocked: {
    label: "Blockiert",
    className:
      "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  },
};

export const MailPage = () => {
  const { canAccess, isPending } = useCanAccess({
    resource: "mailboxes",
    action: "list",
  });
  const notify = useNotify();

  const [messages, setMessages] = useState<EmailMessageRecord[]>([]);
  const [mailboxes, setMailboxes] = useState<MailboxRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [matchFilter, setMatchFilter] = useState<string>("all");
  const [selectedMessage, setSelectedMessage] =
    useState<EmailMessageRecord | null>(null);
  const [newDialogOpen, setNewDialogOpen] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newProvider, setNewProvider] = useState<"imap" | "m365_graph">("imap");
  const [newShared, setNewShared] = useState(false);
  const [newLookback, setNewLookback] = useState("0");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const supabase = getSupabaseClient();

    const [mbRes, msgRes] = await Promise.all([
      supabase
        .from("mailboxes")
        .select("*")
        .order("provider", { ascending: true })
        .order("email_address", { ascending: true }),
      supabase
        .from("email_messages")
        .select("*")
        .order("received_at", { ascending: false })
        .limit(100),
    ]);

    if (mbRes.error || msgRes.error) {
      setLoadError(
        mbRes.error?.message ||
          msgRes.error?.message ||
          "Mail-Tabellen konnten nicht geladen werden (Migration noch offen?).",
      );
      setLoading(false);
      return;
    }

    setMailboxes((mbRes.data ?? []) as MailboxRecord[]);
    setMessages((msgRes.data ?? []) as EmailMessageRecord[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isPending && canAccess) {
      void loadData();
    }
  }, [isPending, canAccess, loadData]);

  const handleToggleMailboxStatus = async (mb: MailboxRecord) => {
    const nextStatus = mb.status === "active" ? "paused" : "active";
    const { error } = await getSupabaseClient()
      .from("mailboxes")
      .update({ status: nextStatus })
      .eq("id", mb.id);

    if (error) {
      notify(`Statusänderung fehlgeschlagen: ${error.message}`, {
        type: "error",
      });
      return;
    }

    notify(
      `${mb.email_address} wurde auf „${STATUS_BADGE[nextStatus].label}“ gesetzt.`,
      { type: "success" },
    );
    await loadData();
  };

  const handleCreateMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newEmail.trim().toLowerCase();
    if (!trimmed.includes("@")) {
      notify("Bitte eine gültige E-Mail-Adresse angeben.", { type: "warning" });
      return;
    }

    setSaving(true);
    const lookback = Math.min(90, Math.max(0, Number(newLookback || 0)));
    const { error } = await getSupabaseClient()
      .from("mailboxes")
      .insert({
        email_address: trimmed,
        display_name: newDisplayName.trim() || null,
        provider: newProvider,
        sync_runtime: newProvider === "imap" ? "railway_imap" : "edge_graph",
        status: "paused",
        is_shared: newShared,
        initial_lookback_days: lookback,
      });

    setSaving(false);
    if (error) {
      notify(`Postfach konnte nicht angelegt werden: ${error.message}`, {
        type: "error",
      });
      return;
    }

    notify(`Postfach ${trimmed} pausiert angelegt.`, { type: "success" });
    setNewEmail("");
    setNewDisplayName("");
    setNewShared(false);
    setNewLookback("0");
    setNewDialogOpen(false);
    await loadData();
  };

  if (isPending) {
    return null;
  }

  if (!canAccess) {
    return (
      <Card className="p-6 max-w-xl mx-auto mt-8 flex items-center gap-3">
        <ShieldAlert className="h-5 w-5 text-amber-600" />
        <p className="text-sm">
          Dieser Bereich ist aktuell nur für Administratoren freigegeben.
        </p>
      </Card>
    );
  }

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredMessages = messages.filter((msg) => {
    if (matchFilter !== "all" && msg.match_status !== matchFilter) {
      return false;
    }
    if (!normalizedSearch) return true;
    return (
      msg.subject.toLowerCase().includes(normalizedSearch) ||
      msg.from_email.toLowerCase().includes(normalizedSearch) ||
      msg.mailbox.toLowerCase().includes(normalizedSearch)
    );
  });

  const activeMailboxesCount = mailboxes.filter(
    (m) => m.status === "active",
  ).length;
  const unmatchedCount = messages.filter(
    (m) => m.match_status === "unmatched",
  ).length;

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Mail className="h-6 w-6 text-primary" />
          <div>
            <h2 className="text-2xl font-semibold">E-Mails & Postfächer</h2>
            <p className="text-sm text-muted-foreground">
              {activeMailboxesCount} von {mailboxes.length} Postfächern aktiv,{" "}
              {unmatchedCount} unzugeordnete Nachrichten im aktuellen Auszug.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Aktualisieren
          </Button>
          <Button size="sm" onClick={() => setNewDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-1.5" />
            Postfach anlegen
          </Button>
        </div>
      </div>

      {loadError && (
        <Card className="p-4 border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-sm">
          {loadError}
        </Card>
      )}

      <Tabs defaultValue="messages" className="space-y-4">
        <TabsList>
          <TabsTrigger value="messages">
            Nachrichten ({messages.length})
          </TabsTrigger>
          <TabsTrigger value="mailboxes">
            Postfächer ({mailboxes.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="messages" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input
              className="max-w-sm"
              placeholder="Betreff, Absender oder Postfach suchen..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              value={matchFilter}
              onChange={(e) => setMatchFilter(e.target.value)}
              aria-label="Zuordnungsstatus filtern"
            >
              <option value="all">Alle Status</option>
              <option value="matched">Zugeordnet</option>
              <option value="unmatched">Offen</option>
              <option value="blocked">Blockiert</option>
            </select>
          </div>

          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-36">Datum</TableHead>
                  <TableHead className="w-24">Richtung</TableHead>
                  <TableHead>Postfach</TableHead>
                  <TableHead>Absender</TableHead>
                  <TableHead>Betreff</TableHead>
                  <TableHead className="w-32">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-sm">
                      Lade Nachrichten...
                    </TableCell>
                  </TableRow>
                ) : filteredMessages.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center py-8 text-sm text-muted-foreground"
                    >
                      Keine Nachrichten gefunden.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredMessages.map((msg) => (
                    <TableRow
                      key={msg.id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => setSelectedMessage(msg)}
                    >
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatDateTime(msg.received_at)}
                      </TableCell>
                      <TableCell>
                        {msg.direction === "inbound" ? (
                          <span className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-300">
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                            Eingang
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300">
                            <ArrowUpRight className="h-3.5 w-3.5" />
                            Ausgang
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{msg.mailbox}</TableCell>
                      <TableCell className="text-xs">{msg.from_email}</TableCell>
                      <TableCell className="text-sm font-medium max-w-md truncate">
                        {msg.subject || "(ohne Betreff)"}
                      </TableCell>
                      <TableCell>
                        <Badge className={MATCH_BADGE[msg.match_status].className}>
                          {MATCH_BADGE[msg.match_status].label}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="mailboxes">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Postfach</TableHead>
                  <TableHead className="w-32">Anbindung</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                  <TableHead className="w-24">Rückblick</TableHead>
                  <TableHead className="w-40">Letzter Erfolg</TableHead>
                  <TableHead>Hinweis / Fehler</TableHead>
                  <TableHead className="w-32 text-right">Aktion</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8 text-sm">
                      Lade Postfächer...
                    </TableCell>
                  </TableRow>
                ) : mailboxes.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center py-8 text-sm text-muted-foreground"
                    >
                      Noch keine Postfächer in public.mailboxes angelegt.
                    </TableCell>
                  </TableRow>
                ) : (
                  mailboxes.map((mb) => (
                    <TableRow key={mb.id}>
                      <TableCell>
                        <div className="font-medium text-sm">
                          {mb.email_address}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {mb.display_name || (mb.is_shared ? "Geteiltes Postfach" : "Persönlich")}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {mb.provider === "imap" ? "Mailcheap IMAP" : "M365 Graph"}
                      </TableCell>
                      <TableCell>
                        <Badge className={STATUS_BADGE[mb.status].className}>
                          {STATUS_BADGE[mb.status].label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {mb.initial_lookback_days} Tage
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatDateTime(mb.last_success_at)}
                      </TableCell>
                      <TableCell className="text-xs text-red-700 dark:text-red-300 max-w-xs truncate">
                        {mb.sync_error || "OK"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleToggleMailboxStatus(mb)}
                        >
                          {mb.status === "active" ? "Pausieren" : "Aktivieren"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={Boolean(selectedMessage)}
        onOpenChange={(open) => {
          if (!open) setSelectedMessage(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          {selectedMessage && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {selectedMessage.subject || "(ohne Betreff)"}
                </DialogTitle>
                <DialogDescription>
                  Von {selectedMessage.from_email} an{" "}
                  {selectedMessage.to_emails.join(", ") || selectedMessage.mailbox}{" "}
                  am {formatDateTime(selectedMessage.received_at)}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge className={MATCH_BADGE[selectedMessage.match_status].className}>
                  {MATCH_BADGE[selectedMessage.match_status].label}
                </Badge>
                <Badge variant="outline">{selectedMessage.folder_name}</Badge>
                {selectedMessage.matched_contact_id && (
                  <Link
                    to={`/contacts/${selectedMessage.matched_contact_id}/show`}
                    className="underline text-primary"
                  >
                    Kontakt öffnen (#{selectedMessage.matched_contact_id})
                  </Link>
                )}
              </div>
              <pre className="whitespace-pre-wrap text-sm bg-muted/50 rounded-md p-4 max-h-96 overflow-y-auto font-sans">
                {selectedMessage.body_text || selectedMessage.body_preview || "(kein Text)"}
              </pre>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={newDialogOpen} onOpenChange={setNewDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Postfach anlegen</DialogTitle>
            <DialogDescription>
              Neue Postfächer starten immer pausiert und können nach Prüfung
              einzeln aktiviert werden.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => void handleCreateMailbox(e)}>
            <div className="space-y-1.5">
              <Label htmlFor="mailbox-email">E-Mail-Adresse</Label>
              <Input
                id="mailbox-email"
                type="email"
                required
                placeholder="name@ewu-web.de"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mailbox-name">Anzeigename (optional)</Label>
              <Input
                id="mailbox-name"
                placeholder="Vertrieb EWU"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mailbox-provider">Anbindung</Label>
                <select
                  id="mailbox-provider"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={newProvider}
                  onChange={(e) =>
                    setNewProvider(e.target.value as "imap" | "m365_graph")
                  }
                >
                  <option value="imap">Mailcheap IMAP</option>
                  <option value="m365_graph">M365 Graph</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mailbox-lookback">Rückblick (Tage)</Label>
                <Input
                  id="mailbox-lookback"
                  type="number"
                  min={0}
                  max={90}
                  value={newLookback}
                  onChange={(e) => setNewLookback(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={newShared}
                onChange={(e) => setNewShared(e.target.checked)}
              />
              Geteiltes Teampostfach (z. B. info@)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewDialogOpen(false)}
              >
                Abbrechen
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Speichern..." : "Pausiert anlegen"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

MailPage.path = "/mail";
