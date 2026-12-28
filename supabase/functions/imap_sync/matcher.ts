export interface ImapEmailPayload {
  message_id: string;
  mailbox: string;
  direction: "inbound" | "outbound";
  from_email: string;
  to_emails: string[];
  subject: string;
  text_body: string;
  received_at: string;
  provider_message_id?: string | null;
  internet_message_id?: string | null;
  folder_name?: string | null;
  cc_emails?: string[] | null;
  body_preview?: string | null;
  has_attachments?: boolean | null;
  raw_headers?: Record<string, string> | null;
}

export interface ContactCandidate {
  id: number;
  sales_id: number;
  company_id?: number | null;
  first_name?: string | null;
  last_name?: string | null;
  email_jsonb: Array<{ email: string; type?: string }> | null;
}

export interface CompanyCandidate {
  id: number;
  sales_id: number;
  name?: string | null;
  website?: string | null;
}

export type SharedMailboxMatchResult =
  | { status: "matched"; contact: ContactCandidate }
  | { status: "ambiguous"; matchingSalesIds: number[] }
  | { status: "unmatched" };

export type EnrichedMatchResult =
  | {
      status: "matched";
      contact: ContactCandidate | null;
      companyId: number | null;
      salesId: number;
      matchedBy: string;
      matchedAddress: string;
      enrichContactEmail?: boolean;
    }
  | { status: "ambiguous"; matchingSalesIds: number[] }
  | { status: "unmatched" };

export const INTERNAL_DOMAINS = new Set([
  "ewu-web.de",
  "karriere.haus",
  "ewu.email",
  "ewu.tools",
  "businesswisser.de",
  "businesswisser.com",
]);

export const GENERIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "gmx.de",
  "gmx.net",
  "gmx.at",
  "gmx.ch",
  "web.de",
  "outlook.com",
  "outlook.de",
  "hotmail.com",
  "hotmail.de",
  "live.com",
  "live.de",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "t-online.de",
  "yahoo.com",
  "yahoo.de",
  "posteo.de",
  "proton.me",
  "protonmail.com",
  "freenet.de",
  "arcor.de",
  "vodafone.de",
  "kabelmail.de",
  "aol.com",
  "aol.de",
  "mail.de",
  "1und1.de",
  "ionos.de",
  "strato.de",
  "arbeitsagentur.de",
  "jobcenter-ge.de",
  "bund.de",
  "sachsen.de",
  "hamburg.de",
  "berlin.de",
  "koeln.de",
  "dresden.de",
  "leipzig.de",
]);

const DOMAIN_ALIASES: Record<string, string[]> = {
  "engagementstiftung-sachsen.de": ["es-sn.de"],
  "es-sn.de": ["engagementstiftung-sachsen.de"],
  "tu-ilmenau.de": ["tu-illmenau.de"],
  "tu-illmenau.de": ["tu-ilmenau.de"],
  "primobius.com": ["sms-group.com"],
  "asb-koeln.de": ["asj.de"],
  "galeria.de": ["karstadt.de"],
};

export function normalizeEmail(value: string): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

export function canonicalizeEmailTypo(email: string): string {
  const norm = normalizeEmail(email);
  const atIdx = norm.lastIndexOf("@");
  if (atIdx <= 0) return norm;
  const local = norm.slice(0, atIdx);
  const domain = norm.slice(atIdx + 1);
  if (domain === "tu-illmenau.de") {
    return `${local}@tu-ilmenau.de`;
  }
  return norm;
}

export function extractEmailDomain(email: string): string | null {
  const norm = normalizeEmail(email);
  const atIdx = norm.lastIndexOf("@");
  if (atIdx <= 0 || atIdx === norm.length - 1) return null;
  return norm.slice(atIdx + 1);
}

export function isInternalAddress(email: string): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  for (const internal of INTERNAL_DOMAINS) {
    if (domain === internal || domain.endsWith(`.${internal}`)) {
      return true;
    }
  }
  return false;
}

export function isCorporateDomain(domain: string | null | undefined): boolean {
  if (!domain) return false;
  const d = domain.trim().toLowerCase();
  if (!d || !d.includes(".")) return false;
  for (const internal of INTERNAL_DOMAINS) {
    if (d === internal || d.endsWith(`.${internal}`)) return false;
  }
  if (GENERIC_EMAIL_DOMAINS.has(d)) return false;
  return true;
}

export function extractDomainFromWebsite(
  website?: string | null,
): string | null {
  if (!website) return null;
  let cleaned = website.trim().toLowerCase();
  if (!cleaned) return null;
  if (!/^https?:\/\//.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  try {
    const url = new URL(cleaned);
    const host = url.hostname.replace(/^www\./, "").trim();
    return isCorporateDomain(host) ? host : null;
  } catch {
    return null;
  }
}

export function expandDomainAliases(domain: string): string[] {
  const d = domain.trim().toLowerCase();
  const extras = DOMAIN_ALIASES[d] ?? [];
  return Array.from(new Set([d, ...extras]));
}

export function parseSharedMailboxes(raw?: string | null): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((entry) => normalizeEmail(entry))
      .filter((entry) => entry.includes("@")),
  );
}

export function isBlockedAddress(
  addresses: string[],
  blocklistPatterns: string[],
): string | null {
  const normalizedPatterns = blocklistPatterns
    .map((pattern) => pattern.trim().toLowerCase())
    .filter(Boolean);

  for (const rawAddress of addresses) {
    const address = normalizeEmail(rawAddress);
    for (const pattern of normalizedPatterns) {
      if (address.includes(pattern)) {
        return pattern;
      }
    }
  }
  return null;
}

export function extractCounterpartyEmails(
  payload: Pick<
    ImapEmailPayload,
    "mailbox" | "direction" | "from_email" | "to_emails" | "cc_emails"
  >,
): string[] {
  const mailbox = normalizeEmail(payload.mailbox);
  const ccList = Array.isArray(payload.cc_emails) ? payload.cc_emails : [];
  const candidates =
    payload.direction === "inbound"
      ? [payload.from_email, ...(payload.to_emails ?? []), ...ccList]
      : [...(payload.to_emails ?? []), ...ccList];

  return Array.from(
    new Set(
      candidates
        .map(normalizeEmail)
        .filter(
          (email) =>
            email.includes("@") &&
            email !== mailbox &&
            !isInternalAddress(email),
        ),
    ),
  );
}

function normalizeNameToken(value?: string | null): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

function contactEmailsNormalized(contact: ContactCandidate): string[] {
  return (contact.email_jsonb ?? [])
    .map((entry) => normalizeEmail(entry?.email ?? ""))
    .filter((email) => email.includes("@") && !isInternalAddress(email));
}

function emailMatchesContact(
  candidateEmail: string,
  contact: ContactCandidate,
): boolean {
  const canonCandidate = canonicalizeEmailTypo(candidateEmail);
  return contactEmailsNormalized(contact).some(
    (ce) => canonicalizeEmailTypo(ce) === canonCandidate,
  );
}

/**
 * Matches an email strictly within the mailbox owner's sales_id scope
 * so freelancers never receive notes from another freelancer's contacts.
 */
export function matchContactForSales(
  counterpartyEmails: string[],
  salesId: number,
  contacts: ContactCandidate[],
): ContactCandidate | null {
  const cleanEmails = counterpartyEmails
    .map(normalizeEmail)
    .filter((e) => e.includes("@") && !isInternalAddress(e));
  if (cleanEmails.length === 0) return null;

  for (const candidateEmail of cleanEmails) {
    for (const contact of contacts) {
      if (contact.sales_id !== salesId) continue;
      if (emailMatchesContact(candidateEmail, contact)) {
        return contact;
      }
    }
  }
  return null;
}

/**
 * Safe fallback routing for an approved shared sales mailbox (e.g. dedicated
 * EWU sales inbox). Only attaches a note when ownership is unambiguous across
 * active sales accounts, preventing cross-freelancer leakage.
 */
export function matchContactForSharedMailbox(
  counterpartyEmails: string[],
  contacts: ContactCandidate[],
  activeSalesIds: Set<number>,
  adminSalesIds: Set<number>,
): SharedMailboxMatchResult {
  const cleanEmails = counterpartyEmails
    .map(normalizeEmail)
    .filter((e) => e.includes("@") && !isInternalAddress(e));
  if (cleanEmails.length === 0) return { status: "unmatched" };

  const matches = contacts.filter((contact) => {
    if (!activeSalesIds.has(contact.sales_id)) return false;
    return cleanEmails.some((ce) => emailMatchesContact(ce, contact));
  });

  if (matches.length === 0) {
    return { status: "unmatched" };
  }

  const distinctSalesIds = Array.from(
    new Set(matches.map((contact) => contact.sales_id)),
  );
  if (distinctSalesIds.length === 1) {
    return { status: "matched", contact: matches[0] };
  }

  const adminMatches = matches.filter((contact) =>
    adminSalesIds.has(contact.sales_id),
  );
  const distinctAdminIds = Array.from(
    new Set(adminMatches.map((contact) => contact.sales_id)),
  );
  if (distinctAdminIds.length === 1) {
    return { status: "matched", contact: adminMatches[0] };
  }

  return { status: "ambiguous", matchingSalesIds: distinctSalesIds };
}

function domainMatchesTarget(
  emailDomain: string,
  targetDomain: string,
): boolean {
  return (
    emailDomain === targetDomain || emailDomain.endsWith(`.${targetDomain}`)
  );
}

/**
 * Matches counterparty emails against:
 * 1. Exact contact email (preserving strict Freelancer RLS isolation; internal Verwalter/Admins share admin contacts)
 * 2. Corporate company domain (from companies.website + corporate contact emails), selecting lastname-matching contact first
 */
export function matchContactOrCompany(params: {
  counterpartyEmails: string[];
  ownerSale: { id: number; administrator: boolean } | null;
  isSharedMailbox: boolean;
  contacts: ContactCandidate[];
  companies: CompanyCandidate[];
  activeSalesIds: Set<number>;
  adminSalesIds: Set<number>;
}): EnrichedMatchResult {
  const cleanEmails = params.counterpartyEmails
    .map(normalizeEmail)
    .filter((e) => e.includes("@") && !isInternalAddress(e));

  if (cleanEmails.length === 0) {
    return { status: "unmatched" };
  }

  const isFreelancerOwner = Boolean(
    params.ownerSale && !params.ownerSale.administrator,
  );
  const isAdminOwner = Boolean(
    params.ownerSale && params.ownerSale.administrator,
  );

  const allowedSalesIds = isFreelancerOwner
    ? new Set([params.ownerSale!.id])
    : isAdminOwner && !params.isSharedMailbox
      ? params.adminSalesIds
      : params.activeSalesIds;

  const scopedContacts = params.contacts.filter((c) =>
    allowedSalesIds.has(Number(c.sales_id)),
  );
  const scopedCompanies = params.companies.filter((c) =>
    allowedSalesIds.has(Number(c.sales_id)),
  );

  // 1a. Prefer exact contact match on ownerSale.id first
  if (params.ownerSale) {
    const direct = matchContactForSales(
      cleanEmails,
      params.ownerSale.id,
      scopedContacts,
    );
    if (direct) {
      const matchedAddress =
        cleanEmails.find((ce) => emailMatchesContact(ce, direct)) ??
        cleanEmails[0];
      return {
        status: "matched",
        contact: direct,
        companyId: direct.company_id ?? null,
        salesId: direct.sales_id,
        matchedBy: "contact_email",
        matchedAddress,
      };
    }
    if (isFreelancerOwner) {
      // Freelancers never cross-match into other sales_ids; continue to step 2 only within their own companies
    }
  }

  // 1b. Admin / Shared exact contact match across allowed scope
  if (!isFreelancerOwner) {
    const sharedExact = matchContactForSharedMailbox(
      cleanEmails,
      scopedContacts,
      allowedSalesIds,
      params.adminSalesIds,
    );
    if (sharedExact.status === "ambiguous") {
      return sharedExact;
    }
    if (sharedExact.status === "matched") {
      const matchedAddress =
        cleanEmails.find((ce) =>
          emailMatchesContact(ce, sharedExact.contact),
        ) ?? cleanEmails[0];
      return {
        status: "matched",
        contact: sharedExact.contact,
        companyId: sharedExact.contact.company_id ?? null,
        salesId: sharedExact.contact.sales_id,
        matchedBy: params.isSharedMailbox
          ? "shared_mailbox_contact_email"
          : "admin_team_contact_email",
        matchedAddress,
      };
    }
  }

  // 2. Corporate domain match against scoped companies
  const companyById = new Map<number, CompanyCandidate>();
  const domainsByCompany = new Map<number, Set<string>>();

  for (const comp of scopedCompanies) {
    companyById.set(comp.id, comp);
    const set = new Set<string>();
    const webDomain = extractDomainFromWebsite(comp.website);
    if (webDomain) {
      for (const alias of expandDomainAliases(webDomain)) {
        if (isCorporateDomain(alias)) set.add(alias);
      }
    }
    domainsByCompany.set(comp.id, set);
  }

  for (const contact of scopedContacts) {
    if (!contact.company_id || !domainsByCompany.has(contact.company_id)) {
      continue;
    }
    const set = domainsByCompany.get(contact.company_id)!;
    for (const ce of contactEmailsNormalized(contact)) {
      const dom = extractEmailDomain(ce);
      if (dom && isCorporateDomain(dom)) {
        for (const alias of expandDomainAliases(dom)) {
          if (isCorporateDomain(alias)) set.add(alias);
        }
      }
    }
  }

  for (const candidateEmail of cleanEmails) {
    const emailDomain = extractEmailDomain(candidateEmail);
    if (!emailDomain || !isCorporateDomain(emailDomain)) continue;

    const matchingCompanies: CompanyCandidate[] = [];
    for (const [compId, domSet] of domainsByCompany.entries()) {
      for (const targetDom of domSet) {
        if (domainMatchesTarget(emailDomain, targetDom)) {
          const comp = companyById.get(compId);
          if (comp) matchingCompanies.push(comp);
          break;
        }
      }
    }

    if (matchingCompanies.length === 0) continue;

    const distinctSales = Array.from(
      new Set(matchingCompanies.map((c) => c.sales_id)),
    );
    let chosenCompany: CompanyCandidate | null = null;
    if (matchingCompanies.length === 1) {
      chosenCompany = matchingCompanies[0];
    } else if (distinctSales.length > 1) {
      const adminComps = matchingCompanies.filter((c) =>
        params.adminSalesIds.has(c.sales_id),
      );
      if (adminComps.length === 1) {
        chosenCompany = adminComps[0];
      } else {
        return { status: "ambiguous", matchingSalesIds: distinctSales };
      }
    } else {
      continue;
    }

    const companyContacts = scopedContacts
      .filter((c) => c.company_id === chosenCompany!.id)
      .sort((a, b) => a.id - b.id);

    if (companyContacts.length === 0) {
      return {
        status: "matched",
        contact: null,
        companyId: chosenCompany.id,
        salesId: chosenCompany.sales_id,
        matchedBy: "company_domain_no_contact",
        matchedAddress: candidateEmail,
      };
    }

    const localPart = normalizeNameToken(
      candidateEmail.slice(0, candidateEmail.lastIndexOf("@")),
    );
    const byLastName = companyContacts.find((c) => {
      const token = normalizeNameToken(c.last_name);
      if (token.length < 3 || token === "frau" || token === "herr") {
        return false;
      }
      return localPart.includes(token);
    });

    if (byLastName) {
      const hasExistingEmails = contactEmailsNormalized(byLastName).length > 0;
      return {
        status: "matched",
        contact: byLastName,
        companyId: chosenCompany.id,
        salesId: byLastName.sales_id,
        matchedBy: "company_domain_lastname",
        matchedAddress: candidateEmail,
        enrichContactEmail: !hasExistingEmails,
      };
    }

    const primaryContact = companyContacts[0];
    return {
      status: "matched",
      contact: primaryContact,
      companyId: chosenCompany.id,
      salesId: primaryContact.sales_id,
      matchedBy: "company_domain",
      matchedAddress: candidateEmail,
    };
  }

  return { status: "unmatched" };
}

/**
 * Builds compact search terms (corporate domains + non-corporate exact contact emails)
 * for targeted historical mailbox scanning without flooding unrelated emails.
 */
export function buildBackfillTargets(params: {
  contacts: ContactCandidate[];
  companies: CompanyCandidate[];
}): {
  domains: string[];
  exactEmails: string[];
  searchTerms: string[];
} {
  const domainSet = new Set<string>();
  const exactEmailSet = new Set<string>();

  for (const comp of params.companies) {
    const webDom = extractDomainFromWebsite(comp.website);
    if (webDom) {
      for (const alias of expandDomainAliases(webDom)) {
        if (isCorporateDomain(alias)) domainSet.add(alias);
      }
    }
  }

  for (const contact of params.contacts) {
    for (const email of contactEmailsNormalized(contact)) {
      const dom = extractEmailDomain(email);
      if (dom && isCorporateDomain(dom)) {
        for (const alias of expandDomainAliases(dom)) {
          if (isCorporateDomain(alias)) domainSet.add(alias);
        }
      } else {
        exactEmailSet.add(email);
      }
    }
  }

  const domains = Array.from(domainSet).sort();
  const exactEmails = Array.from(exactEmailSet)
    .filter((email) => {
      const dom = extractEmailDomain(email);
      return !dom || !domains.some((d) => domainMatchesTarget(dom, d));
    })
    .sort();

  return {
    domains,
    exactEmails,
    searchTerms: [...domains, ...exactEmails],
  };
}

export function stripNullBytes(value?: string | null): string {
  return String(value ?? "")
    .split("\0")
    .join("");
}

export function buildBodyPreview(text: string, maxLength = 240): string {
  return stripNullBytes(text).replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function formatImapNoteText(
  payload: Pick<
    ImapEmailPayload,
    "direction" | "from_email" | "to_emails" | "subject" | "text_body"
  >,
): string {
  const directionLabel =
    payload.direction === "inbound" ? "E-Mail-Eingang" : "E-Mail-Ausgang";
  const subject = stripNullBytes(payload.subject).trim() || "(ohne Betreff)";
  const body = stripNullBytes(payload.text_body).trim().slice(0, 8000);
  const recipients = payload.to_emails.join(", ");
  return [
    `**${directionLabel}: ${subject}**`,
    `Von: ${payload.from_email} | An: ${recipients}`,
    "",
    body,
  ].join("\n");
}
