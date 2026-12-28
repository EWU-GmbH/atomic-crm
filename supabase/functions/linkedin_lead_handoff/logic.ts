export type LeadQuelle = "ewu" | "eigenakquise";

export interface LinkedInLeadPayload {
  linkedin_url?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  title?: string | null;
  company_name?: string | null;
  message?: string | null;
  channel?: string | null;
  lead_quelle?: string | null;
  requested_at?: string | null;
  status?: string | null;
  sales_id?: number | null;
  create_deal?: boolean | null;
  deal_name?: string | null;
  deal_stage?: string | null;
  deal_amount?: number | null;
  deal_description?: string | null;
  deal_geschaeftstyp?: string | null;
  deal_durchfuehrungsform?: string | null;
}

export interface NormalizedLinkedInLead {
  linkedin_url: string | null;
  linkedin_match_key: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  title: string | null;
  company_name: string | null;
  message: string;
  channel: string;
  lead_quelle: LeadQuelle;
  requested_at: string;
  status: string;
  sales_id: number | null;
  create_deal: boolean;
  deal_name: string | null;
  deal_stage: string;
  deal_amount: number | null;
  deal_description: string | null;
  deal_geschaeftstyp: "selbstzahler" | "b2b";
  deal_durchfuehrungsform: "einzel" | "gruppe_workshop" | "mischform";
}

export type ValidationResult =
  | { ok: true; data: NormalizedLinkedInLead }
  | { ok: false; errors: string[] };

const ALLOWED_LEAD_QUELLEN = new Set<LeadQuelle>(["ewu", "eigenakquise"]);
const ALLOWED_NOTE_STATUSES = new Set(["cold", "warm", "hot", "in-contract"]);
const ALLOWED_DEAL_STAGES = new Set([
  "opportunity",
  "proposal-sent",
  "in-negociation",
  "won",
  "lost",
  "delayed",
]);
const ALLOWED_GESCHAEFTSTYPEN = new Set(["selbstzahler", "b2b"]);
const ALLOWED_DURCHFUEHRUNGSFORMEN = new Set([
  "einzel",
  "gruppe_workshop",
  "mischform",
]);

function trimmedOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeEmail(raw: unknown): string | null {
  const email = trimmedOrNull(raw);
  return email ? email.toLowerCase() : null;
}

/**
 * Normalizes a LinkedIn URL for storage (https, no query/hash, no trailing slashes, lowercase).
 */
export function normalizeLinkedInUrl(raw: unknown): string | null {
  const trimmed = trimmedOrNull(raw);
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withScheme);
    const protocol = "https:";
    const host = url.hostname.toLowerCase();
    const path = url.pathname.replace(/\/+$/, "").toLowerCase();
    return `${protocol}//${host}${path}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}

/**
 * Canonical matching key so http/https, www./de. subdomains, query params and trailing slashes match.
 */
export function getLinkedInMatchKey(raw: unknown): string | null {
  const normalized = normalizeLinkedInUrl(raw);
  if (!normalized) return null;
  try {
    const url = new URL(normalized);
    const host = url.hostname
      .toLowerCase()
      .replace(/^(?:www\.|[a-z]{2}\.)/, "");
    const path = url.pathname.replace(/\/+$/, "").toLowerCase();
    return `${host}${path}`;
  } catch {
    return normalized;
  }
}

export function validateLinkedInLeadPayload(
  raw: unknown,
  nowIso: string = new Date().toISOString(),
): ValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Payload must be a JSON object"] };
  }

  const input = raw as LinkedInLeadPayload;
  const errors: string[] = [];

  const linkedinUrl = normalizeLinkedInUrl(input.linkedin_url);
  const linkedinMatchKey = getLinkedInMatchKey(linkedinUrl);
  const email = normalizeEmail(input.email);

  if (!linkedinUrl && !email) {
    errors.push("At least one of linkedin_url or email is required");
  }

  if (linkedinUrl && !linkedinUrl.includes("linkedin.com/")) {
    errors.push("linkedin_url must be a linkedin.com URL");
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push("email must be a valid email address");
  }

  const firstName = trimmedOrNull(input.first_name);
  const lastName = trimmedOrNull(input.last_name);
  if (!firstName && !lastName) {
    errors.push("At least one of first_name or last_name is required");
  }

  // Default lead_quelle is explicitly 'ewu' per JW decision (2026-12-28)
  const rawLeadQuelle = trimmedOrNull(input.lead_quelle)?.toLowerCase() ?? "ewu";
  if (!ALLOWED_LEAD_QUELLEN.has(rawLeadQuelle as LeadQuelle)) {
    errors.push("lead_quelle must be 'ewu' or 'eigenakquise'");
  }

  const message = trimmedOrNull(input.message);
  if (!message) {
    errors.push("message is required");
  }

  let requestedAt = nowIso;
  const rawRequestedAt = trimmedOrNull(input.requested_at);
  if (rawRequestedAt) {
    const parsed = Date.parse(rawRequestedAt);
    if (Number.isNaN(parsed)) {
      errors.push("requested_at must be a valid ISO date string");
    } else {
      requestedAt = new Date(parsed).toISOString();
    }
  }

  const rawStatus = trimmedOrNull(input.status)?.toLowerCase() ?? "warm";
  if (!ALLOWED_NOTE_STATUSES.has(rawStatus)) {
    errors.push("status must be one of cold, warm, hot, in-contract");
  }

  const salesId =
    input.sales_id === null || input.sales_id === undefined
      ? null
      : Number(input.sales_id);
  if (salesId !== null && (!Number.isInteger(salesId) || salesId <= 0)) {
    errors.push("sales_id must be a positive integer");
  }

  const createDeal = Boolean(input.create_deal);
  const rawDealStage =
    trimmedOrNull(input.deal_stage)?.toLowerCase() ?? "opportunity";
  if (createDeal && !ALLOWED_DEAL_STAGES.has(rawDealStage)) {
    errors.push(
      "deal_stage must be one of opportunity, proposal-sent, in-negociation, won, lost, delayed",
    );
  }

  const dealAmount =
    input.deal_amount === null || input.deal_amount === undefined
      ? null
      : Number(input.deal_amount);
  if (dealAmount !== null && (!Number.isFinite(dealAmount) || dealAmount < 0)) {
    errors.push("deal_amount must be a non-negative number");
  }

  const rawGeschaeftstyp =
    trimmedOrNull(input.deal_geschaeftstyp)?.toLowerCase() ?? "b2b";
  if (createDeal && !ALLOWED_GESCHAEFTSTYPEN.has(rawGeschaeftstyp)) {
    errors.push("deal_geschaeftstyp must be 'selbstzahler' or 'b2b'");
  }

  const rawDurchfuehrungsform =
    trimmedOrNull(input.deal_durchfuehrungsform)?.toLowerCase() ?? "einzel";
  if (createDeal && !ALLOWED_DURCHFUEHRUNGSFORMEN.has(rawDurchfuehrungsform)) {
    errors.push(
      "deal_durchfuehrungsform must be 'einzel', 'gruppe_workshop' or 'mischform'",
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      linkedin_url: linkedinUrl,
      linkedin_match_key: linkedinMatchKey,
      first_name: firstName,
      last_name: lastName,
      email,
      phone: trimmedOrNull(input.phone),
      title: trimmedOrNull(input.title),
      company_name: trimmedOrNull(input.company_name),
      message: message!,
      channel: trimmedOrNull(input.channel) ?? "Direktnachricht",
      lead_quelle: rawLeadQuelle as LeadQuelle,
      requested_at: requestedAt,
      status: rawStatus,
      sales_id: salesId,
      create_deal: createDeal,
      deal_name: trimmedOrNull(input.deal_name),
      deal_stage: rawDealStage,
      deal_amount: dealAmount,
      deal_description: trimmedOrNull(input.deal_description),
      deal_geschaeftstyp: rawGeschaeftstyp as "selbstzahler" | "b2b",
      deal_durchfuehrungsform: rawDurchfuehrungsform as
        | "einzel"
        | "gruppe_workshop"
        | "mischform",
    },
  };
}

/**
 * Formats the contact note text with explicit LinkedIn provenance metadata.
 */
export function formatLinkedInContactNote(
  lead: Pick<
    NormalizedLinkedInLead,
    "requested_at" | "channel" | "lead_quelle" | "linkedin_url" | "message"
  >,
): string {
  const datePart = lead.requested_at.slice(0, 10);
  const lines = [
    "Quelle: LinkedIn",
    `Datum: ${datePart}`,
    `Kanal/Art: ${lead.channel}`,
    `Lead-Quelle: ${lead.lead_quelle}`,
  ];
  if (lead.linkedin_url) {
    lines.push(`Profil: ${lead.linkedin_url}`);
  }
  lines.push("", lead.message);
  return lines.join("\n");
}

/**
 * Merges a tag ID into a contacts.tags bigint[] array without duplicates.
 */
export function mergeTagIds(
  existingTags: unknown,
  tagId: number,
): number[] {
  const result = new Set<number>();
  if (Array.isArray(existingTags)) {
    for (const item of existingTags) {
      const n = Number(item);
      if (Number.isInteger(n) && n > 0) {
        result.add(n);
      }
    }
  }
  result.add(tagId);
  return Array.from(result);
}

/**
 * Merges an email into a contacts.email_jsonb array without case-insensitive duplicates.
 */
export function mergeEmailJsonb(
  existingEmails: unknown,
  email: string | null,
): Array<{ email: string; type: string }> {
  const items: Array<{ email: string; type: string }> = [];
  const seen = new Set<string>();

  if (Array.isArray(existingEmails)) {
    for (const entry of existingEmails) {
      if (entry && typeof entry === "object" && "email" in entry) {
        const rawEmail = trimmedOrNull((entry as { email?: unknown }).email);
        if (!rawEmail) continue;
        const lower = rawEmail.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        const type =
          trimmedOrNull((entry as { type?: unknown }).type) ?? "Work";
        items.push({ email: lower, type });
      }
    }
  }

  if (email && !seen.has(email.toLowerCase())) {
    items.push({ email: email.toLowerCase(), type: "Work" });
  }

  return items;
}

/**
 * Merges a phone number into a contacts.phone_jsonb array without duplicates.
 */
export function mergePhoneJsonb(
  existingPhones: unknown,
  phone: string | null,
): Array<{ number: string; type: string }> {
  const items: Array<{ number: string; type: string }> = [];
  const seen = new Set<string>();

  if (Array.isArray(existingPhones)) {
    for (const entry of existingPhones) {
      if (entry && typeof entry === "object" && "number" in entry) {
        const rawNum = trimmedOrNull((entry as { number?: unknown }).number);
        if (!rawNum) continue;
        const key = rawNum.replace(/\s+/g, "");
        if (seen.has(key)) continue;
        seen.add(key);
        const type =
          trimmedOrNull((entry as { type?: unknown }).type) ?? "Work";
        items.push({ number: rawNum, type });
      }
    }
  }

  if (phone) {
    const key = phone.replace(/\s+/g, "");
    if (!seen.has(key)) {
      items.push({ number: phone, type: "Work" });
    }
  }

  return items;
}

/**
 * Constant-time string comparison using SHA-256 digests via Web Crypto API.
 */
export async function verifyBearerTokenConstantTime(
  authHeader: string | null,
  expectedSecret: string,
): Promise<boolean> {
  if (!authHeader || !expectedSecret) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;

  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expectedSecret)),
  ]);

  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  if (a.length !== b.length) return false;

  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
