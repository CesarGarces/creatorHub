// ============================================================
// Capability tokens (HMAC-SHA256) — the secure link.
//
//   join    from the share link. Anyone holding it may join as a
//           viewer of ONE room until it expires or the host rotates
//           the link (lv = link version).
//   host    minted by the API for the authenticated creator (JWT
//           checked there). The only way to get control rights.
//   viewer  issued to a guest after joining: reconnects as the same
//           person (same id, same name) without typing it again.
//
// Format: base64url(JSON claims) "." base64url(HMAC(secret, claims)).
// Several secrets may be configured: the first signs, all verify
// (key rotation without logging everyone out). The key id travels in
// the claims so verification costs one HMAC.
// ============================================================

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { fail, ok, type Result } from "../shared/errors";

export type TokenType = "join" | "host" | "viewer";

interface BaseClaims {
  /** Room id. */
  rid: string;
  /** Expiry, epoch ms. */
  exp: number;
}
export interface JoinClaims extends BaseClaims {
  typ: "join";
  /** Link version: rotating the link bumps it and kills older links. */
  lv: number;
}
export interface HostClaims extends BaseClaims {
  typ: "host";
  /** Host (platform user) id. */
  hid: string;
}
export interface ViewerClaims extends BaseClaims {
  typ: "viewer";
  vid: string;
  /** Sanitized display name (signed: can't be swapped on reconnect). */
  nm: string;
}
export type TokenClaims = JoinClaims | HostClaims | ViewerClaims;
type ClaimsOf<T extends TokenType> = Extract<TokenClaims, { typ: T }>;

export interface TokenService {
  sign(claims: TokenClaims): string;
  /** Verifies signature, shape and expiry; any token type. */
  verifyAny(token: unknown): Result<TokenClaims>;
  /** Same, and the token must be of the `expected` type. */
  verify<T extends TokenType>(token: unknown, expected: T): Result<ClaimsOf<T>>;
}

/** Tokens are short; anything longer is rejected before any work. */
export const MAX_TOKEN_LENGTH = 1024;
export const MIN_SECRET_LENGTH = 32;

function keyId(secret: string): string {
  return createHash("sha256").update(secret).digest("hex").slice(0, 8);
}

function hasValidShape(claims: Record<string, unknown>): boolean {
  if (typeof claims.rid !== "string" || typeof claims.exp !== "number") {
    return false;
  }
  switch (claims.typ) {
    case "join":
      return Number.isInteger(claims.lv);
    case "host":
      return typeof claims.hid === "string";
    case "viewer":
      return typeof claims.vid === "string" && typeof claims.nm === "string";
    default:
      return false;
  }
}

export function createTokenService(options: {
  secrets: readonly string[];
  now?: () => number;
}): TokenService {
  if (options.secrets.length === 0) {
    throw new Error("live-engine: at least one token secret is required");
  }
  for (const s of options.secrets) {
    if (s.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `live-engine: token secrets need ${MIN_SECRET_LENGTH}+ characters`,
      );
    }
  }
  const now = options.now ?? (() => Date.now());
  const keys = new Map(options.secrets.map((s) => [keyId(s), s]));
  const signingSecret = options.secrets[0]!;
  const signingKid = keyId(signingSecret);

  const mac = (secret: string, body: string) =>
    createHmac("sha256", secret).update(body).digest();

  const sign = (claims: TokenClaims): string => {
    const body = Buffer.from(
      JSON.stringify({ ...claims, kid: signingKid }),
    ).toString("base64url");
    return `${body}.${mac(signingSecret, body).toString("base64url")}`;
  };

  const verifyAny = (token: unknown): Result<TokenClaims> => {
    if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) {
      return fail("INVALID_TOKEN", "Invalid link");
    }
    const dot = token.indexOf(".");
    if (dot <= 0 || dot !== token.lastIndexOf(".")) {
      return fail("INVALID_TOKEN", "Invalid link");
    }
    const body = token.slice(0, dot);
    const signature = Buffer.from(token.slice(dot + 1), "base64url");

    let claims: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(
        Buffer.from(body, "base64url").toString("utf8"),
      );
      if (typeof parsed !== "object" || parsed === null) throw new Error();
      claims = parsed as Record<string, unknown>;
    } catch {
      return fail("INVALID_TOKEN", "Invalid link");
    }

    const secret =
      typeof claims.kid === "string" ? keys.get(claims.kid) : undefined;
    if (!secret) return fail("INVALID_TOKEN", "Invalid link");
    const expectedMac = mac(secret, body);
    if (
      signature.length !== expectedMac.length ||
      !timingSafeEqual(signature, expectedMac)
    ) {
      return fail("INVALID_TOKEN", "Invalid link");
    }
    // Signature is valid from here on: the claims are ours.
    if (!hasValidShape(claims)) {
      return fail("INVALID_TOKEN", "Invalid link");
    }
    if ((claims.exp as number) <= now()) {
      return fail("TOKEN_EXPIRED", "This link has expired");
    }
    const { kid: _kid, ...rest } = claims;
    return ok(rest as unknown as TokenClaims);
  };

  return {
    sign,
    verifyAny,
    verify<T extends TokenType>(token: unknown, expected: T) {
      const result = verifyAny(token);
      if (!result.ok) return result;
      if (result.value.typ !== expected) {
        return fail("INVALID_TOKEN", "Invalid link");
      }
      return ok(result.value as ClaimsOf<T>);
    },
  };
}
