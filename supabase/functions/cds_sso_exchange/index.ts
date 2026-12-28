import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
import { corsHeaders, OptionsMiddleware } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  buildPublicSsoConfigResponse,
  DEFAULT_CDS_OIDC_ISSUER,
  handleCdsSsoExchange,
  parseAllowedRedirectUris,
  type CdsSsoConfig,
  type LinkedSaleRow,
  type VerifiedOidcClaims,
} from "./logic.ts";

let cachedIssuer: string | null = null;
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks(issuer: string) {
  const normalized = issuer.replace(/\/$/, "");
  if (cachedJwks && cachedIssuer === normalized) {
    return cachedJwks;
  }
  cachedIssuer = normalized;
  cachedJwks = createRemoteJWKSet(
    new URL(`${normalized}/.well-known/jwks.json`),
  );
  return cachedJwks;
}

function readConfig(): CdsSsoConfig {
  return {
    issuer: (Deno.env.get("CDS_OIDC_ISSUER") ?? DEFAULT_CDS_OIDC_ISSUER).trim(),
    clientId: (Deno.env.get("CDS_OAUTH_CLIENT_ID") ?? "").trim(),
    clientSecret: (Deno.env.get("CDS_OAUTH_CLIENT_SECRET") ?? "").trim(),
    allowedRedirectUris: parseAllowedRedirectUris(
      Deno.env.get("CDS_SSO_ALLOWED_REDIRECT_URIS"),
    ),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

Deno.serve(async (req: Request) =>
  OptionsMiddleware(req, async (req) => {
    const config = readConfig();

    if (req.method === "GET") {
      return jsonResponse(buildPublicSsoConfigResponse(config), 200);
    }

    if (req.method !== "POST") {
      return jsonResponse(
        { code: "method_not_allowed", message: "Method Not Allowed" },
        405,
      );
    }

    let payload: Record<string, unknown>;
    try {
      payload = (await req.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse(
        { code: "invalid_json", message: "Ungültige Anfrage." },
        400,
      );
    }

    const result = await handleCdsSsoExchange(payload, {
      config,
      exchangeAuthorizationCode: async ({
        tokenEndpoint,
        code,
        codeVerifier,
        redirectUri,
        clientId,
        clientSecret,
      }) => {
        const form = new URLSearchParams({
          grant_type: "authorization_code",
          code,
          code_verifier: codeVerifier,
          redirect_uri: redirectUri,
          client_id: clientId,
          client_secret: clientSecret,
        });

        const res = await fetch(tokenEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
        });

        if (!res.ok) {
          throw new Error(`Token endpoint returned ${res.status}`);
        }

        const data = (await res.json()) as {
          id_token?: string;
          access_token?: string;
        };
        if (!data?.id_token || !data?.access_token) {
          throw new Error("Missing id_token or access_token");
        }
        return {
          idToken: data.id_token,
          accessToken: data.access_token,
        };
      },
      verifyTokens: async ({ idToken, accessToken, issuer, clientId }) => {
        const jwks = getJwks(issuer);
        const [idVerified, accessVerified] = await Promise.all([
          jwtVerify(idToken, jwks, { issuer, audience: clientId }),
          jwtVerify(accessToken, jwks, { issuer }),
        ]);
        return {
          idClaims: idVerified.payload as unknown as VerifiedOidcClaims,
          accessClaims: accessVerified.payload as unknown as VerifiedOidcClaims,
        };
      },
      findSaleByCdsProfileId: async (cdsProfileId) => {
        const { data, error } = await supabaseAdmin
          .from("sales")
          .select("id, email, disabled, administrator, cds_profile_id")
          .eq("cds_profile_id", cdsProfileId)
          .maybeSingle();
        if (error) {
          throw error;
        }
        return (data as LinkedSaleRow | null) ?? null;
      },
      findUnlinkedSaleByEmail: async (email) => {
        const { data, error } = await supabaseAdmin
          .from("sales")
          .select("id, email, disabled, administrator, cds_profile_id")
          .eq("email", email)
          .is("cds_profile_id", null)
          .maybeSingle();
        if (error) {
          throw error;
        }
        return (data as LinkedSaleRow | null) ?? null;
      },
      linkSaleToCdsProfile: async (saleId, cdsProfileId) => {
        const { error } = await supabaseAdmin
          .from("sales")
          .update({ cds_profile_id: cdsProfileId })
          .eq("id", saleId)
          .is("cds_profile_id", null);
        if (error) {
          throw error;
        }
      },
      generateMagicLinkTokenHash: async (email) => {
        const { data, error } = await supabaseAdmin.auth.admin.generateLink({
          type: "magiclink",
          email,
        });
        if (error || !data?.properties?.hashed_token) {
          throw error ?? new Error("Missing hashed_token");
        }
        return data.properties.hashed_token;
      },
    });

    return jsonResponse(result.body, result.status);
  }),
);
