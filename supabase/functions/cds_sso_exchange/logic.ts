export const DEFAULT_CDS_OIDC_ISSUER =
  "https://acqhwrnliotysomvrlxk.supabase.co/auth/v1";

export const DEFAULT_ALLOWED_REDIRECT_URIS = ["https://crm.ewu-web.de/cds-sso"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface CdsSsoConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  allowedRedirectUris: string[];
}

export interface ExchangeRequestInput {
  code?: unknown;
  code_verifier?: unknown;
  redirect_uri?: unknown;
}

export interface VerifiedOidcClaims {
  sub?: unknown;
  email?: unknown;
  groups?: unknown;
  user_metadata?: {
    groups?: unknown;
  };
}

export interface LinkedSaleRow {
  id: number;
  email: string;
  disabled: boolean;
  administrator: boolean;
  cds_profile_id: string | null;
}

export interface CdsSsoDeps {
  config: CdsSsoConfig;
  exchangeAuthorizationCode: (params: {
    tokenEndpoint: string;
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId: string;
    clientSecret: string;
  }) => Promise<{ idToken: string; accessToken: string }>;
  verifyTokens: (params: {
    idToken: string;
    accessToken: string;
    issuer: string;
    clientId: string;
  }) => Promise<{
    idClaims: VerifiedOidcClaims;
    accessClaims: VerifiedOidcClaims;
  }>;
  findSaleByCdsProfileId: (
    cdsProfileId: string,
  ) => Promise<LinkedSaleRow | null>;
  findUnlinkedSaleByEmail: (email: string) => Promise<LinkedSaleRow | null>;
  linkSaleToCdsProfile: (saleId: number, cdsProfileId: string) => Promise<void>;
  generateMagicLinkTokenHash: (email: string) => Promise<string>;
}

export type CdsSsoResult =
  | {
      ok: true;
      status: 200;
      body: {
        token_hash: string;
        email: string;
        sales_id: number;
      };
    }
  | {
      ok: false;
      status: 400 | 401 | 403 | 500 | 503;
      body: {
        code: string;
        message: string;
      };
    };

export function parseAllowedRedirectUris(raw?: string | null): string[] {
  const extra = (raw ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_REDIRECT_URIS, ...extra]));
}

export function buildPublicSsoConfigResponse(config: CdsSsoConfig) {
  const enabled = Boolean(
    config.issuer && config.clientId && config.clientSecret,
  );
  return {
    enabled,
    authorization_endpoint: enabled
      ? `${config.issuer.replace(/\/$/, "")}/oauth/authorize`
      : null,
    client_id: enabled ? config.clientId : null,
  };
}

export function extractGroups(claims: VerifiedOidcClaims): string[] {
  const direct = Array.isArray(claims.groups) ? claims.groups : [];
  const nested = Array.isArray(claims.user_metadata?.groups)
    ? claims.user_metadata.groups
    : [];
  return Array.from(
    new Set(
      [...direct, ...nested].filter(
        (g): g is string => typeof g === "string" && g.trim().length > 0,
      ),
    ),
  );
}

export async function handleCdsSsoExchange(
  input: ExchangeRequestInput,
  deps: CdsSsoDeps,
): Promise<CdsSsoResult> {
  const { config } = deps;
  if (!config.issuer || !config.clientId || !config.clientSecret) {
    return {
      ok: false,
      status: 503,
      body: {
        code: "sso_not_configured",
        message: "Die CDS-Anmeldung ist derzeit nicht konfiguriert.",
      },
    };
  }

  const code = typeof input.code === "string" ? input.code.trim() : "";
  const codeVerifier =
    typeof input.code_verifier === "string" ? input.code_verifier.trim() : "";
  const redirectUri =
    typeof input.redirect_uri === "string" ? input.redirect_uri.trim() : "";

  if (code.length < 8 || code.length > 2048) {
    return {
      ok: false,
      status: 400,
      body: {
        code: "invalid_code",
        message: "Ungültiger Autorisierungscode.",
      },
    };
  }

  if (codeVerifier.length < 43 || codeVerifier.length > 128) {
    return {
      ok: false,
      status: 400,
      body: {
        code: "invalid_pkce",
        message: "Ungültiger Sicherheitsparameter (PKCE).",
      },
    };
  }

  if (!config.allowedRedirectUris.includes(redirectUri)) {
    return {
      ok: false,
      status: 400,
      body: {
        code: "invalid_redirect_uri",
        message: "Nicht erlaubte Weiterleitungs-Adresse.",
      },
    };
  }

  const issuer = config.issuer.replace(/\/$/, "");
  let tokens: { idToken: string; accessToken: string };
  try {
    tokens = await deps.exchangeAuthorizationCode({
      tokenEndpoint: `${issuer}/oauth/token`,
      code,
      codeVerifier,
      redirectUri,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });
  } catch {
    return {
      ok: false,
      status: 401,
      body: {
        code: "token_exchange_failed",
        message:
          "Der CDS-Anmeldecode ist abgelaufen oder ungültig. Bitte erneut versuchen.",
      },
    };
  }

  let verified: {
    idClaims: VerifiedOidcClaims;
    accessClaims: VerifiedOidcClaims;
  };
  try {
    verified = await deps.verifyTokens({
      idToken: tokens.idToken,
      accessToken: tokens.accessToken,
      issuer,
      clientId: config.clientId,
    });
  } catch {
    return {
      ok: false,
      status: 401,
      body: {
        code: "invalid_oidc_token",
        message: "Das CDS-Sicherheitstoken konnte nicht verifiziert werden.",
      },
    };
  }

  const cdsProfileId =
    typeof verified.idClaims.sub === "string"
      ? verified.idClaims.sub.trim()
      : "";
  const accessSub =
    typeof verified.accessClaims.sub === "string"
      ? verified.accessClaims.sub.trim()
      : "";

  if (
    !UUID_REGEX.test(cdsProfileId) ||
    (accessSub && accessSub !== cdsProfileId)
  ) {
    return {
      ok: false,
      status: 401,
      body: {
        code: "invalid_subject",
        message: "Ungültige Benutzerkennung im CDS-Token.",
      },
    };
  }

  const groups = extractGroups({
    groups: [
      ...(Array.isArray(verified.idClaims.groups)
        ? verified.idClaims.groups
        : []),
      ...(Array.isArray(verified.accessClaims.groups)
        ? verified.accessClaims.groups
        : []),
    ],
    user_metadata: verified.accessClaims.user_metadata,
  });

  if (!groups.includes("Verwalter")) {
    return {
      ok: false,
      status: 403,
      body: {
        code: "cds_role_not_allowed",
        message:
          "Die CDS-Anmeldung im CRM steht nur aktiven Verwaltern und Administratoren zur Verfügung.",
      },
    };
  }

  let sale = await deps.findSaleByCdsProfileId(cdsProfileId);

  if (!sale) {
    const email =
      typeof verified.idClaims.email === "string"
        ? verified.idClaims.email.trim().toLowerCase()
        : "";
    if (email) {
      const unlinked = await deps.findUnlinkedSaleByEmail(email);
      if (unlinked && !unlinked.disabled) {
        await deps.linkSaleToCdsProfile(unlinked.id, cdsProfileId);
        sale = { ...unlinked, cds_profile_id: cdsProfileId };
      }
    }
  }

  if (!sale) {
    return {
      ok: false,
      status: 403,
      body: {
        code: "crm_account_not_linked",
        message:
          "Für dieses CDS-Profil ist noch kein AtomicCRM-Konto freigeschaltet.",
      },
    };
  }

  if (sale.disabled) {
    return {
      ok: false,
      status: 403,
      body: {
        code: "crm_account_disabled",
        message: "Ihr AtomicCRM-Zugang ist deaktiviert.",
      },
    };
  }

  try {
    const tokenHash = await deps.generateMagicLinkTokenHash(sale.email);
    if (!tokenHash) {
      throw new Error("Empty token_hash");
    }
    return {
      ok: true,
      status: 200,
      body: {
        token_hash: tokenHash,
        email: sale.email,
        sales_id: sale.id,
      },
    };
  } catch {
    return {
      ok: false,
      status: 500,
      body: {
        code: "session_issue_failed",
        message: "Die AtomicCRM-Sitzung konnte nicht erstellt werden.",
      },
    };
  }
}
