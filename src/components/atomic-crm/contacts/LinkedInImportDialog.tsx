import { Linkedin } from "lucide-react";
import { useDataProvider, useNotify, useRefresh } from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LEAD_QUELLE_CHOICES, type LeadQuelle } from "../ewu/ewuOptions";
import type { CrmDataProvider } from "../providers/types";

function normalizeLinkedInUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(
      trimmed.startsWith("http") ? trimmed : `https://${trimmed}`,
    );
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

export const LinkedInImportDialog = () => {
  const [open, setOpen] = useState(false);
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [title, setTitle] = useState("");
  const [email, setEmail] = useState("");
  const [leadQuelle, setLeadQuelle] = useState<LeadQuelle>("eigenakquise");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const refresh = useRefresh();

  const resetForm = () => {
    setLinkedinUrl("");
    setFirstName("");
    setLastName("");
    setCompanyName("");
    setTitle("");
    setEmail("");
    setLeadQuelle("eigenakquise");
    setMessage("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) {
      notify("Vorname und Nachname sind Pflichtfelder", { type: "warning" });
      return;
    }

    setSubmitting(true);
    try {
      const normalizedUrl = normalizeLinkedInUrl(linkedinUrl);

      // Duplicate check on normalized LinkedIn URL within current user's RLS scope
      if (normalizedUrl) {
        const { data: existing } = await dataProvider.getList("contacts", {
          filter: { "linkedin_url@ilike": normalizedUrl },
          pagination: { page: 1, perPage: 1 },
          sort: { field: "id", order: "ASC" },
        });
        if (existing.length > 0) {
          notify(
            `Kontakt mit dieser LinkedIn-URL existiert bereits (#${existing[0].id}).`,
            { type: "warning" },
          );
          setSubmitting(false);
          return;
        }
      }

      let companyId: number | undefined;
      if (companyName.trim()) {
        const { data: companies } = await dataProvider.getList("companies", {
          filter: { "name@ilike": companyName.trim() },
          pagination: { page: 1, perPage: 1 },
          sort: { field: "id", order: "ASC" },
        });
        if (companies.length > 0) {
          companyId = Number(companies[0].id);
        } else {
          const { data: newCompany } = await dataProvider.create("companies", {
            data: { name: companyName.trim() },
          });
          companyId = Number(newCompany.id);
        }
      }

      const now = new Date().toISOString();
      const { data: createdContact } = await dataProvider.create("contacts", {
        data: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          title: title.trim() || undefined,
          company_id: companyId,
          linkedin_url: normalizedUrl || undefined,
          email_jsonb: email.trim()
            ? [{ email: email.trim().toLowerCase(), type: "Work" }]
            : [],
          phone_jsonb: [],
          lead_quelle: leadQuelle,
          linkedin_import_message: message.trim() || null,
          linkedin_imported_at: now,
          first_seen: now,
          last_seen: now,
          status: "warm",
          tags: [],
        },
      });

      if (message.trim()) {
        await dataProvider.create("contact_notes", {
          data: {
            contact_id: createdContact.id,
            text: `**LinkedIn-Anfrage (${leadQuelle})**\n\n${message.trim()}`,
            date: now,
            status: "warm",
          },
        });
      }

      notify("LinkedIn-Anfrage erfolgreich importiert", { type: "success" });
      resetForm();
      setOpen(false);
      refresh();
    } catch {
      notify("LinkedIn-Import fehlgeschlagen", { type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 h-9"
      >
        <Linkedin className="w-4 h-4" />
        LinkedIn-Import
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>LinkedIn-Anfrage erfassen</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="li-url">LinkedIn-Profil-URL</Label>
              <Input
                id="li-url"
                placeholder="https://www.linkedin.com/in/..."
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="li-first">Vorname *</Label>
                <Input
                  id="li-first"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="li-last">Nachname *</Label>
                <Input
                  id="li-last"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="li-company">Unternehmen</Label>
                <Input
                  id="li-company"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="li-title">Position</Label>
                <Input
                  id="li-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="li-email">E-Mail (optional)</Label>
                <Input
                  id="li-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="li-source">Lead-Quelle *</Label>
                <select
                  id="li-source"
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  value={leadQuelle}
                  onChange={(e) => setLeadQuelle(e.target.value as LeadQuelle)}
                >
                  {LEAD_QUELLE_CHOICES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="li-msg">Nachricht / Anfrage</Label>
              <Textarea
                id="li-msg"
                rows={4}
                placeholder="LinkedIn-Nachricht hier einfügen..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                Abbrechen
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Wird importiert..." : "Kontakt anlegen"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
