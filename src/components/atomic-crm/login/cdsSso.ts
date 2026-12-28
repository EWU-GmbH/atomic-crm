import { getSupabaseClient } from "../providers/supabase/supabase";
import { config } from "../root/config";

const PKCE_STORAGE_KEY = "ewu.cds_sso.pkce.v1";
const CURRENT_SALE_CACHE_KEY = "RaStore.auth.current_sale";
const MAX_STATE_AGE_MS = 10 * 60 * 1000;

interface StoredPkceState {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  returnHash: string;
  createdAt: number;
}

interface PublicSsoConfig {
  enabled?: boolean;
  authorization_endpoint?: string | null;
  client_id?: string | null;
}

interface ExchangeSuccessResponse {
  token_hash: string;
  email: string;
  sales_id: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function sha256Base64Url(plain: string): Promise<string> {
  const data = new TextEncoder().encode(plain);
  const digest = await window.crypto.subtle.digest("SHA-256", data);
  return toBase64Url(new Uint8Array(digest));
}

function getEndpointUrl(): string {
  const baseUrl = config.supabaseUrl?.replace(/\/$/, "");
  if (!baseUrl) {
    throw new Error("Supabase-Konfiguration fehlt.");
  }
  return `${baseUrl}/functions/v1/cds_sso_exchange`;
}

function getRequestHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (config.supabasePublishableKey) {
    headers.apikey = config.supabasePublishableKey;
  }
  return headers;
}

export function isCdsSsoAvailable(): boolean {
  return Boolean(config.supabaseUrl && !config.isDemo);
}

export async function startCdsSsoLogin(returnHash = "#/"): Promise<void> {
  const res = await fetch(getEndpointUrl(), {
    method: "GET",
    headers: getRequestHeaders(),
  });

  if (!res.ok) {
    throw new Error(
      "Die CDS-Anmeldung ist momentan nicht erreichbar. Bitte versuchen Sie es erneut.",
    );
  }

  const pub = (await res.json()) as PublicSsoConfig;
  if (!pub.enabled || !pub.authorization_endpoint || !pub.client_id) {
    throw new Error("Die CDS-Anmeldung ist noch nicht aktiv konfiguriert.");
  }

  const state = randomBase64Url(24);
  const codeVerifier = randomBase64Url(48);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const redirectUri = `${window.location.origin}/cds-sso`;

  const stored: StoredPkceState = {
    state,
    codeVerifier,
    redirectUri,
    returnHash: returnHash.startsWith("#") ? returnHash : "#/",
    createdAt: Date.now(),
  };
  window.sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify(stored));

  const authorizeUrl = new URL(pub.authorization_endpoint);
  authorizeUrl.searchParams.set("client_id", pub.client_id);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "openid email profile");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  window.location.assign(authorizeUrl.toString());
}

export async function completeCdsSsoCallback(
  search: string,
): Promise<{ returnHash: string }> {
  const params = new URLSearchParams(search);
  const oauthError = params.get("error");
  if (oauthError) {
    window.sessionStorage.removeItem(PKCE_STORAGE_KEY);
    if (oauthError === "access_denied") {
      throw new Error("Die Anmeldung über das CDS wurde abgebrochen.");
    }
    throw new Error(
      params.get("error_description") ||
        "Die CDS-Autorisierung konnte nicht abgeschlossen werden.",
    );
  }

  const code = params.get("code")?.trim() ?? "";
  const state = params.get("state")?.trim() ?? "";
  if (!code || !state) {
    throw new Error("Unvollständige Rückmeldung vom CDS-Anmeldedienst.");
  }

  const rawStored = window.sessionStorage.getItem(PKCE_STORAGE_KEY);
  window.sessionStorage.removeItem(PKCE_STORAGE_KEY);
  if (!rawStored) {
    throw new Error(
      "Die Anmeldesitzung ist abgelaufen. Bitte starten Sie die CDS-Anmeldung erneut.",
    );
  }

  let stored: StoredPkceState;
  try {
    stored = JSON.parse(rawStored) as StoredPkceState;
  } catch {
    throw new Error("Ungültiger lokaler Anmeldestatus.");
  }

  if (
    stored.state !== state ||
    Date.now() - stored.createdAt > MAX_STATE_AGE_MS
  ) {
    throw new Error(
      "Sicherheitsprüfung fehlgeschlagen oder abgelaufen. Bitte erneut über CDS anmelden.",
    );
  }

  const exchangeRes = await fetch(getEndpointUrl(), {
    method: "POST",
    headers: getRequestHeaders(),
    body: JSON.stringify({
      code,
      code_verifier: stored.codeVerifier,
      redirect_uri: stored.redirectUri,
    }),
  });

  const payload = (await exchangeRes.json().catch(() => null)) as
    (ExchangeSuccessResponse & { message?: string }) | null;

  if (!exchangeRes.ok || !payload?.token_hash) {
    throw new Error(
      payload?.message || "Die Anmeldung über das CDS wurde abgelehnt.",
    );
  }

  window.localStorage.removeItem(CURRENT_SALE_CACHE_KEY);

  const { error: otpError } = await getSupabaseClient().auth.verifyOtp({
    token_hash: payload.token_hash,
    type: "magiclink",
  });

  if (otpError) {
    throw new Error(
      "Die CRM-Sitzung konnte nicht aktiviert werden. Bitte erneut versuchen.",
    );
  }

  return { returnHash: stored.returnHash || "#/" };
}
