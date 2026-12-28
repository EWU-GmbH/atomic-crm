import { describe, expect, it, vi } from "vitest";
import {
  buildPublicSsoConfigResponse,
  handleCdsSsoExchange,
  parseAllowedRedirectUris,
  type CdsSsoDeps,
} from "./logic";

const VALID_VERIFIER = "a".repeat(64);
const VALID_REDIRECT = "https://crm.ewu-web.de/cds-sso";
const VALID_SUB = "81364a58-1632-411b-a735-61ab14e22df7";

function makeDeps(overrides: Partial<CdsSsoDeps> = {}): CdsSsoDeps {
  return {
    config: {
      issuer: "https://acqhwrnliotysomvrlxk.supabase.co/auth/v1",
      clientId: "client-uuid-1",
      clientSecret: "secret-value",
      allowedRedirectUris: [VALID_REDIRECT],
    },
    exchangeAuthorizationCode: vi.fn().mockResolvedValue({
      idToken: "id-token",
      accessToken: "access-token",
    }),
    verifyTokens: vi.fn().mockResolvedValue({
      idClaims: { sub: VALID_SUB, email: "pb@ewu-web.de" },
      accessClaims: { sub: VALID_SUB, groups: ["Verwalter", "Berater"] },
    }),
    findSaleByCdsProfileId: vi.fn().mockResolvedValue({
      id: 6,
      email: "pb@ewu-web.de",
      disabled: false,
      administrator: true,
      cds_profile_id: VALID_SUB,
    }),
    findUnlinkedSaleByEmail: vi.fn().mockResolvedValue(null),
    linkSaleToCdsProfile: vi.fn().mockResolvedValue(undefined),
    generateMagicLinkTokenHash: vi.fn().mockResolvedValue("hashed_otp_123"),
    ...overrides,
  };
}

describe("cds_sso_exchange logic", () => {
  it("exposes only public OAuth parameters in config response", () => {
    const deps = makeDeps();
    const pub = buildPublicSsoConfigResponse(deps.config);
    expect(pub).toEqual({
      enabled: true,
      authorization_endpoint:
        "https://acqhwrnliotysomvrlxk.supabase.co/auth/v1/oauth/authorize",
      client_id: "client-uuid-1",
    });
    expect(JSON.stringify(pub)).not.toContain("secret-value");
  });

  it("issues a magiclink token_hash for an active linked CDS Verwalter", async () => {
    const deps = makeDeps();
    const res = await handleCdsSsoExchange(
      {
        code: "auth_code_123456",
        code_verifier: VALID_VERIFIER,
        redirect_uri: VALID_REDIRECT,
      },
      deps,
    );

    expect(res).toEqual({
      ok: true,
      status: 200,
      body: {
        token_hash: "hashed_otp_123",
        email: "pb@ewu-web.de",
        sales_id: 6,
      },
    });
  });

  it("rejects CDS users without Verwalter group (e.g. berater or projektverwalter)", async () => {
    const deps = makeDeps({
      verifyTokens: vi.fn().mockResolvedValue({
        idClaims: { sub: VALID_SUB, email: "coach@ewu-web.de" },
        accessClaims: { sub: VALID_SUB, groups: ["Berater"] },
      }),
    });

    const res = await handleCdsSsoExchange(
      {
        code: "auth_code_123456",
        code_verifier: VALID_VERIFIER,
        redirect_uri: VALID_REDIRECT,
      },
      deps,
    );

    expect(res.ok).toBe(false);
    expect(res.status).toBe(403);
    if (!res.ok) {
      expect(res.body.code).toBe("cds_role_not_allowed");
    }
  });

  it("rejects unlinked CDS profiles (e.g. excluded test accounts)", async () => {
    const deps = makeDeps({
      findSaleByCdsProfileId: vi.fn().mockResolvedValue(null),
      findUnlinkedSaleByEmail: vi.fn().mockResolvedValue(null),
    });

    const res = await handleCdsSsoExchange(
      {
        code: "auth_code_123456",
        code_verifier: VALID_VERIFIER,
        redirect_uri: VALID_REDIRECT,
      },
      deps,
    );

    expect(res.ok).toBe(false);
    expect(res.status).toBe(403);
    if (!res.ok) {
      expect(res.body.code).toBe("crm_account_not_linked");
    }
  });

  it("rejects disabled CRM accounts immediately", async () => {
    const deps = makeDeps({
      findSaleByCdsProfileId: vi.fn().mockResolvedValue({
        id: 6,
        email: "pb@ewu-web.de",
        disabled: true,
        administrator: true,
        cds_profile_id: VALID_SUB,
      }),
    });

    const res = await handleCdsSsoExchange(
      {
        code: "auth_code_123456",
        code_verifier: VALID_VERIFIER,
        redirect_uri: VALID_REDIRECT,
      },
      deps,
    );

    expect(res.ok).toBe(false);
    expect(res.status).toBe(403);
    if (!res.ok) {
      expect(res.body.code).toBe("crm_account_disabled");
    }
  });

  it("rejects disallowed redirect_uri values", async () => {
    const deps = makeDeps();
    const res = await handleCdsSsoExchange(
      {
        code: "auth_code_123456",
        code_verifier: VALID_VERIFIER,
        redirect_uri: "https://evil.example/cds-sso",
      },
      deps,
    );

    expect(res.ok).toBe(false);
    expect(res.status).toBe(400);
  });

  it("merges default and configured redirect URIs without duplicates", () => {
    expect(
      parseAllowedRedirectUris(
        "http://localhost:5173/cds-sso, https://crm.ewu-web.de/cds-sso",
      ),
    ).toEqual([
      "https://crm.ewu-web.de/cds-sso",
      "http://localhost:5173/cds-sso",
    ]);
  });
});
