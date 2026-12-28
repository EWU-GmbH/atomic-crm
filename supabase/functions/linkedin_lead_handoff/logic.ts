export type LeadQuelle = "ewu" | "eigenakquise";

export const DEFAULT_ACTOR_SALES_ID = 4;

const KNOWN_ACTOR_LABELS: Record<number, string> = {
  4: "Jörg Wallberg",
  12: "Diana Mazmanyan",
};

export interface LinkedInActivityPayload {
  text?: string | null;
  note_text?: string | null;
  type?: string | null;
  actor_sales_id?: number | null;
  activity_at?: string | null;
  external_event_id?: string | null;
}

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
  deal_id?: number | null;
  deal_name?: string | null;
  deal_stage?: string | null;
  deal_amount?: number | null;
  deal_description?: string | null;
  deal_geschaeftstyp?: string | null;
  deal_durchfuehrungsform?: string | null;
  deal_note_text?: string | null;
  actor_sales_id?: number | null;
  activity_at?: string | null;
  external_event_id?: string | null;
  activity?: LinkedInActivityPayload | null;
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
  message: string | null;
  channel: string;
  lead_quelle: LeadQuelle;
  requested_at: string;
  status: string;
  sales_id: number | null;
  create_deal: boolean;
  deal_id: number | null;
  deal_name: string | null;
  deal_stage: string;
  deal_stage_provided: boolean;
  deal_amount: number | null;
  deal_description: string | null;
  deal_geschaeftstyp: "selbstzahler" | "b2b";
  deal_durchfuehrungsform: "einzel" | "gruppe_workshop" | "mischform";
  deal_note_text: string | null;
  activity_type: string | null;
  actor_sales_id: number;
  activity_at: string;
  external_event_id: string | null;
}

export interface DealCandidate {
  id: number;
  stage: string;
  contact_ids?: unknown;
  archived_at?: string | null;
}

export interface DealNoteCandidate {
  id: number;
  text: string | null;
}

export type ValidationResult =
  | { ok: true; data: NormalizedLinkedInLead }
  | { ok: false; errors: string[] };

const ALLOWED_LEAD_QUELLEN = new Set<LeadQuelle>(["ewu", "eigenakquise"]);
const ALLOWED_NOTE_STATUSES = new Set(["cold", "warm", "hot", "in-contract"]);
export const ALLOWED_DEAL_STAGES = new Set([
  "opportunity",
  "proposal-sent",
  "in-negociation",
  "won",
  "lost",
  "delayed",
]);
const CLOSED_DEAL_STAGES = new Set(["won", "lost"]);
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

export function formatActorLabel(salesId: number): string {
  return KNOWN_ACTOR_LABELS[salesId] ?? `Sales #${salesId}`;
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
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

function parsePositiveInt(raw: unknown): number | null | "invalid" {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return "invalid";
  return num;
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

  let activityObj: LinkedInActivityPayload = {};
  if (input.activity !== null && input.activity !== undefined) {
    if (typeof input.activity !== "object" || Array.isArray(input.activity)) {
      errors.push("activity must be a JSON object");
    } else {
      activityObj = input.activity;
    }
  }

  const dealIdParsed = parsePositiveInt(input.deal_id);
  if (dealIdParsed === "invalid") {
    errors.push("deal_id must be a positive integer");
  }
  const dealId = dealIdParsed === "invalid" ? null : dealIdParsed;

  const linkedinUrl = normalizeLinkedInUrl(input.linkedin_url);
  const linkedinMatchKey = getLinkedInMatchKey(linkedinUrl);
  const email = normalizeEmail(input.email);

  if (!linkedinUrl && !email && dealId === null) {
    errors.push(
      "At least one of linkedin_url, email, or deal_id is required",
    );
  }

  if (linkedinUrl && !linkedinUrl.includes("linkedin.com/")) {
    errors.push("linkedin_url must be a linkedin.com URL");
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push("email must be a valid email address");
  }

  // Default lead_quelle is explicitly 'ewu' per JW decision (2026-12-28)
  const rawLeadQuelle = trimmedOrNull(input.lead_quelle)?.toLowerCase() ?? "ewu";
  if (!ALLOWED_LEAD_QUELLEN.has(rawLeadQuelle as LeadQuelle)) {
    errors.push("lead_quelle must be 'ewu' or 'eigenakquise'");
  }

  const message = trimmedOrNull(input.message);
  const dealNoteText =
    trimmedOrNull(activityObj.text) ??
    trimmedOrNull(activityObj.note_text) ??
    trimmedOrNull(input.deal_note_text);
  const activityType = trimmedOrNull(activityObj.type);

  const explicitDealStage = trimmedOrNull(input.deal_stage)?.toLowerCase();
  const dealStageProvided = explicitDealStage !== undefined && explicitDealStage !== null;
  const rawDealStage = explicitDealStage ?? "opportunity";

  if (dealStageProvided && !ALLOWED_DEAL_STAGES.has(rawDealStage)) {
    errors.push(
      "deal_stage must be one of opportunity, proposal-sent, in-negociation, won, lost, delayed",
    );
  }

  if (!message && !dealNoteText && !dealStageProvided) {
    errors.push(
      "At least one of message, activity/deal_note_text, or deal_stage is required",
    );
  }

  const firstName = trimmedOrNull(input.first_name);
  const lastName = trimmedOrNull(input.last_name);
  const isActivityOrStageOnly = !message;
  if (!firstName && !lastName && !isActivityOrStageOnly && dealId === null) {
    errors.push("At least one of first_name or last_name is required");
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

  let activityAt = requestedAt;
  const rawActivityAt =
    trimmedOrNull(activityObj.activity_at) ?? trimmedOrNull(input.activity_at);
  if (rawActivityAt) {
    const parsed = Date.parse(rawActivityAt);
    if (Number.isNaN(parsed)) {
      errors.push("activity_at must be a valid ISO date string");
    } else {
      activityAt = new Date(parsed).toISOString();
    }
  }

  const rawStatus = trimmedOrNull(input.status)?.toLowerCase() ?? "warm";
  if (!ALLOWED_NOTE_STATUSES.has(rawStatus)) {
    errors.push("status must be one of cold, warm, hot, in-contract");
  }

  const salesIdParsed = parsePositiveInt(input.sales_id);
  if (salesIdParsed === "invalid") {
    errors.push("sales_id must be a positive integer");
  }
  const salesId = salesIdParsed === "invalid" ? null : salesIdParsed;

  const rawActorSalesId =
    activityObj.actor_sales_id !== null &&
    activityObj.actor_sales_id !== undefined
      ? activityObj.actor_sales_id
      : input.actor_sales_id;
  const actorSalesIdParsed = parsePositiveInt(rawActorSalesId);
  if (actorSalesIdParsed === "invalid") {
    errors.push("actor_sales_id must be a positive integer");
  }
  const actorSalesId =
    actorSalesIdParsed === "invalid" || actorSalesIdParsed === null
      ? DEFAULT_ACTOR_SALES_ID
      : actorSalesIdParsed;

  const externalEventId =
    trimmedOrNull(activityObj.external_event_id) ??
    trimmedOrNull(input.external_event_id);
  if (externalEventId) {
    if (externalEventId.length > 200) {
      errors.push("external_event_id must be at most 200 characters");
    }
    if (/[\r\n]/.test(externalEventId)) {
      errors.push("external_event_id must not contain line breaks");
    }
  }

  const createDeal = Boolean(input.create_deal);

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
      message,
      channel: trimmedOrNull(input.channel) ?? "Direktnachricht",
      lead_quelle: rawLeadQuelle as LeadQuelle,
      requested_at: requestedAt,
      status: rawStatus,
      sales_id: salesId,
      create_deal: createDeal,
      deal_id: dealId,
      deal_name: trimmedOrNull(input.deal_name),
      deal_stage: rawDealStage,
      deal_stage_provided: dealStageProvided,
      deal_amount: dealAmount,
      deal_description: trimmedOrNull(input.deal_description),
      deal_geschaeftstyp: rawGeschaeftstyp as "selbstzahler" | "b2b",
      deal_durchfuehrungsform: rawDurchfuehrungsform as
        | "einzel"
        | "gruppe_workshop"
        | "mischform",
      deal_note_text: dealNoteText,
      activity_type: activityType,
      actor_sales_id: actorSalesId,
      activity_at: activityAt,
      external_event_id: externalEventId,
    },
  };
}

/**
 * Formats the contact note text with explicit LinkedIn provenance metadata.
 */
export function formatLinkedInContactNote(
  lead: Pick<
    NormalizedLinkedInLead,
    "requested_at" | "channel" | "lead_quelle" | "linkedin_url"
  > & { message: string },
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
 * Computes a deterministic deduplication event ID for a LinkedIn deal note.
 */
export async function computeDealNoteEventId(params: {
  explicitEventId?: string | null;
  dealId: number;
  actorSalesId: number;
  activityAt: string;
  text: string;
}): Promise<string> {
  const explicit = trimmedOrNull(params.explicitEventId);
  if (explicit) return explicit;

  const source = [
    params.dealId,
    params.actorSalesId,
    params.activityAt,
    params.text.trim(),
  ].join("|");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(source),
  );
  const hex = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `li-${hex.slice(0, 24)}`;
}

/**
 * Formats a deal note entry with explicit LinkedIn provenance, actor, timestamp and Event-ID.
 */
export function formatLinkedInDealNote(params: {
  actorSalesId: number;
  activityAt: string;
  activityType?: string | null;
  eventId: string;
  text: string;
}): string {
  const lines = [
    "Quelle: LinkedIn",
    `Akteur: ${formatActorLabel(params.actorSalesId)} (sales_id: ${params.actorSalesId})`,
    `Zeitpunkt: ${params.activityAt}`,
  ];
  const activityType = trimmedOrNull(params.activityType);
  if (activityType) {
    lines.push(`Aktion: ${activityType}`);
  }
  lines.push(`Event-ID: ${params.eventId}`, "", params.text);
  return lines.join("\n");
}

/**
 * Exact line-level match for `Event-ID: <eventId>` to avoid prefix collisions (e.g. evt-1 vs evt-10).
 */
export function hasMatchingDealNoteEventId<T extends DealNoteCandidate>(
  rows: readonly T[],
  eventId: string,
): T | null {
  const targetLine = `Event-ID: ${eventId}`;
  for (const row of rows) {
    if (!row.text) continue;
    const lines = row.text.split(/\r?\n/);
    if (lines.includes(targetLine)) {
      return row;
    }
  }
  return null;
}

/**
 * Picks the best non-archived deal for a contact: prefers open deals (not won/lost), newest id first.
 */
export function selectExistingDeal<T extends DealCandidate>(
  deals: readonly T[],
): T | null {
  const active = deals.filter((deal) => !deal.archived_at);
  if (active.length === 0) return null;

  const sorted = [...active].sort((a, b) => {
    const aOpen = !CLOSED_DEAL_STAGES.has(a.stage);
    const bOpen = !CLOSED_DEAL_STAGES.has(b.stage);
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    return Number(b.id) - Number(a.id);
  });

  return sorted[0];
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
