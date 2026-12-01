// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { GrantRecord, Principal } from "@invook/ports";
import { permissions as allPermissions, type Permission } from "@invook/schema";
import type { Platform } from "./platform.js";

/**
 * Invook's own OAuth 2.1 authorization server for MCP clients such as
 * claude.ai, Claude Code and ChatGPT. Public clients only, with PKCE S256.
 *
 * Nothing but grants is stored. Client ids, consent requests, codes and
 * tokens are signed with the server secret and carry their own expiry. A
 * grant per person and client is the source of truth: revoking it ends every
 * token that client holds. Codes and refresh tokens are single use, tracked in
 * this process's memory.
 */

export const ACCESS_TOKEN_SECONDS = 60 * 60;
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;
const CODE_SECONDS = 2 * 60;
const REQUEST_SECONDS = 15 * 60;
const MAX_REDIRECT_URIS = 10;
const MAX_CLIENT_NAME = 80;

export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unsupported_grant_type"
  | "unsupported_response_type"
  | "invalid_scope"
  | "invalid_target"
  | "invalid_redirect_uri"
  | "invalid_client_metadata"
  | "access_denied";

export class OAuthError extends Error {
  constructor(
    readonly code: OAuthErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type OAuthServerOptions = {
  /** The API origin, without a trailing slash. Tokens and metadata name it as the issuer. */
  readonly issuer: string;
  readonly secret: string;
  /** The web page where a signed-in person allows or denies a client. */
  readonly consentPage: string;
  readonly now?: () => number;
};

type ClientClaims = { readonly cid: string; readonly name: string; readonly uris: string[] };
type RequestClaims = {
  readonly cid: string;
  readonly name: string;
  readonly uri: string;
  readonly state: string | null;
  readonly chal: string;
  readonly scope: Permission[];
  readonly exp: number;
};
type CodeClaims = {
  readonly cid: string;
  readonly uid: string;
  readonly uri: string;
  readonly chal: string;
  readonly scope: Permission[];
  readonly jti: string;
  readonly exp: number;
};
export type TokenClaims = {
  readonly cid: string;
  readonly uid: string;
  readonly aud: string;
  readonly scope: Permission[];
  readonly jti: string;
  readonly exp: number;
};

const PREFIX = {
  client: "invcl_",
  request: "invrq_",
  code: "invcd_",
  access: "invat_",
  refresh: "invrt_",
} as const;

export type AuthorizeResult =
  /** Send the browser to the consent page. */
  | { readonly kind: "consent"; readonly url: string }
  /** Send the browser back to the client with an error. */
  | { readonly kind: "redirect"; readonly url: string };

export type TokenResponse = {
  readonly access_token: string;
  readonly token_type: "Bearer";
  readonly expires_in: number;
  readonly refresh_token: string;
  readonly scope: string;
};

export class OAuthServer {
  /** The protected resource: the MCP endpoint, exactly as people enter it in their AI client. */
  readonly resource: string;
  private readonly used = new Map<string, number>();

  constructor(private readonly options: OAuthServerOptions) {
    this.resource = `${options.issuer}/mcp`;
  }

  get issuer(): string {
    return this.options.issuer;
  }

  /** RFC 8414 authorization server metadata. */
  metadata() {
    const issuer = this.options.issuer;
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [...allPermissions],
      authorization_response_iss_parameter_supported: true,
    };
  }

  /** RFC 9728 protected resource metadata for the MCP endpoint. */
  resourceMetadata() {
    return {
      resource: this.resource,
      authorization_servers: [this.options.issuer],
      scopes_supported: [...allPermissions],
      bearer_methods_supported: ["header"],
      resource_name: "Invook",
    };
  }

  /** RFC 7591 dynamic client registration. Every client is public and uses PKCE. */
  register(body: unknown) {
    const input = (typeof body === "object" && body !== null ? body : {}) as Record<
      string,
      unknown
    >;
    const uris = input.redirect_uris;
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      uris.length > MAX_REDIRECT_URIS ||
      !uris.every((uri): uri is string => typeof uri === "string" && validRedirectUri(uri))
    ) {
      throw new OAuthError(
        "invalid_redirect_uri",
        "redirect_uris must list 1 to 10 https URLs or http loopback URLs, without fragments.",
      );
    }
    const grants = input.grant_types;
    if (
      grants !== undefined &&
      (!Array.isArray(grants) ||
        !grants.every((grant) => grant === "authorization_code" || grant === "refresh_token"))
    ) {
      throw new OAuthError(
        "invalid_client_metadata",
        "Only the authorization_code and refresh_token grants are supported.",
      );
    }
    const rawName = typeof input.client_name === "string" ? input.client_name.trim() : "";
    const name = (rawName || "AI client").slice(0, MAX_CLIENT_NAME);
    const cid = `${randomBytes(6).toString("hex")}.${Buffer.from(name).toString("base64url")}`;
    const clientId = this.sign("client", { cid, name, uris });
    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(this.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  /**
   * Check an authorization request. A request whose client or redirect URI is
   * not valid is refused outright, because sending the browser there would be
   * an open redirect. Other problems go back to the client as errors.
   */
  authorize(params: Readonly<Record<string, string | undefined>>): AuthorizeResult {
    const client = this.open<ClientClaims>("client", params.client_id ?? "");
    if (!client) {
      throw new OAuthError("invalid_client", "This app is not registered with Invook.");
    }
    const redirectUri = params.redirect_uri ?? "";
    if (!client.uris.some((registered) => redirectMatches(registered, redirectUri))) {
      throw new OAuthError(
        "invalid_redirect_uri",
        "The redirect URI is not one this app registered.",
      );
    }
    const state = params.state ?? null;
    const back = (code: OAuthErrorCode, description: string): AuthorizeResult => ({
      kind: "redirect",
      url: this.redirectWith(redirectUri, {
        error: code,
        error_description: description,
        ...(state !== null ? { state } : {}),
      }),
    });
    if (state !== null && state.length > 2000) {
      return back("invalid_request", "The state is too long.");
    }
    if (params.response_type !== "code") {
      return back("unsupported_response_type", "Only response_type=code is supported.");
    }
    const challenge = params.code_challenge ?? "";
    if (params.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
      return back("invalid_request", "PKCE with code_challenge_method=S256 is required.");
    }
    if (params.resource && !this.acceptsResource(params.resource)) {
      return back("invalid_target", `The resource must be ${this.resource}.`);
    }
    const request = this.sign("request", {
      cid: client.cid,
      name: client.name,
      uri: redirectUri,
      state,
      chal: challenge,
      scope: parseScope(params.scope),
      exp: this.now() + REQUEST_SECONDS * 1000,
    } satisfies RequestClaims);
    const consent = new URL(this.options.consentPage);
    consent.searchParams.set("request", request);
    return { kind: "consent", url: consent.toString() };
  }

  /** What the consent page shows about a pending request. */
  describe(request: string) {
    const claims = this.openRequest(request);
    return {
      clientName: claims.name,
      redirectHost: new URL(claims.uri).host,
      permissions: claims.scope,
    };
  }

  /** The person allowed the client: record the grant and send the browser back with a code. */
  async approve(platform: Platform, principal: Principal, request: string): Promise<string> {
    if (principal.tokenKind === "oauth") {
      throw new OAuthError("access_denied", "An app cannot approve another app. Sign in instead.");
    }
    const claims = this.openRequest(request);
    const scope = claims.scope.filter((permission) => principal.permissions.includes(permission));
    if (scope.length === 0) {
      throw new OAuthError("invalid_scope", "Your account cannot grant what this app asked for.");
    }
    const existing = await platform.grants.getActive(principal.userId, claims.cid);
    const grant: GrantRecord = {
      id: existing?.id ?? `grant_${randomBytes(9).toString("base64url")}`,
      userId: principal.userId,
      clientId: claims.cid,
      permissions: scope,
      createdAt: existing?.createdAt ?? platform.now(),
      revokedAt: null,
      lastSeenAt: existing?.lastSeenAt ?? null,
    };
    await platform.grants.upsert(grant);
    const code = this.sign("code", {
      cid: claims.cid,
      uid: principal.userId,
      uri: claims.uri,
      chal: claims.chal,
      scope,
      jti: randomBytes(12).toString("base64url"),
      exp: this.now() + CODE_SECONDS * 1000,
    } satisfies CodeClaims);
    return this.redirectWith(claims.uri, {
      code,
      ...(claims.state !== null ? { state: claims.state } : {}),
    });
  }

  /** The person said no: send the browser back to the client with access_denied. */
  deny(request: string): string {
    const claims = this.openRequest(request);
    return this.redirectWith(claims.uri, {
      error: "access_denied",
      error_description: "The person did not allow this app.",
      ...(claims.state !== null ? { state: claims.state } : {}),
    });
  }

  /** The token endpoint: exchange a code, or rotate a refresh token. */
  async token(
    platformFor: (userId: string) => Platform,
    form: Readonly<Record<string, string | undefined>>,
  ): Promise<TokenResponse> {
    if (form.grant_type === "authorization_code") {
      const code = this.open<CodeClaims>("code", form.code ?? "");
      if (!code || this.wasUsed(code.jti)) {
        throw new OAuthError("invalid_grant", "The code is not valid, has expired or was used.");
      }
      const client = this.open<ClientClaims>("client", form.client_id ?? "");
      if (!client || client.cid !== code.cid) {
        throw new OAuthError("invalid_grant", "The code was issued to a different client.");
      }
      if (form.redirect_uri !== code.uri) {
        throw new OAuthError("invalid_grant", "redirect_uri does not match the authorization.");
      }
      const verifier = form.code_verifier ?? "";
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || s256(verifier) !== code.chal) {
        throw new OAuthError("invalid_grant", "The code_verifier does not match.");
      }
      if (form.resource && !this.acceptsResource(form.resource)) {
        throw new OAuthError("invalid_target", `The resource must be ${this.resource}.`);
      }
      this.markUsed(code.jti, code.exp);
      await this.requireGrant(platformFor(code.uid), code.uid, code.cid);
      return this.issue(code.uid, code.cid, code.scope);
    }
    if (form.grant_type === "refresh_token") {
      const refresh = this.open<TokenClaims>("refresh", form.refresh_token ?? "");
      if (!refresh || this.wasUsed(refresh.jti)) {
        throw new OAuthError("invalid_grant", "The refresh token is not valid or was used.");
      }
      if (form.client_id) {
        const client = this.open<ClientClaims>("client", form.client_id);
        if (!client || client.cid !== refresh.cid) {
          throw new OAuthError("invalid_grant", "The refresh token belongs to a different client.");
        }
      }
      this.markUsed(refresh.jti, refresh.exp);
      await this.requireGrant(platformFor(refresh.uid), refresh.uid, refresh.cid);
      return this.issue(refresh.uid, refresh.cid, refresh.scope);
    }
    throw new OAuthError(
      "unsupported_grant_type",
      "Use grant_type=authorization_code or grant_type=refresh_token.",
    );
  }

  /** The claims of a valid access token for the MCP endpoint, or null. */
  readAccessToken(token: string): TokenClaims | null {
    const claims = this.open<TokenClaims>("access", token);
    return claims && claims.aud === this.resource ? claims : null;
  }

  /** Who an access token acts for, while its grant still stands. */
  async principal(platform: Platform, claims: TokenClaims): Promise<Principal | null> {
    const grant = await platform.grants.getActive(claims.uid, claims.cid);
    if (!grant) {
      return null;
    }
    const user = await platform.users.get(claims.uid);
    return {
      userId: claims.uid,
      email: user?.email ?? null,
      clientId: claims.cid,
      permissions: claims.scope.filter((permission) => grant.permissions.includes(permission)),
      tokenKind: "oauth",
    };
  }

  private issue(uid: string, cid: string, scope: Permission[]): TokenResponse {
    const now = this.now();
    const access = this.sign("access", {
      cid,
      uid,
      aud: this.resource,
      scope,
      jti: randomBytes(12).toString("base64url"),
      exp: now + ACCESS_TOKEN_SECONDS * 1000,
    } satisfies TokenClaims);
    const refresh = this.sign("refresh", {
      cid,
      uid,
      aud: this.resource,
      scope,
      jti: randomBytes(12).toString("base64url"),
      exp: now + REFRESH_TOKEN_SECONDS * 1000,
    } satisfies TokenClaims);
    return {
      access_token: access,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_SECONDS,
      refresh_token: refresh,
      scope: scope.join(" "),
    };
  }

  private async requireGrant(platform: Platform, uid: string, cid: string): Promise<void> {
    if (!(await platform.grants.getActive(uid, cid))) {
      throw new OAuthError("invalid_grant", "This app was disconnected. Connect it again.");
    }
  }

  private openRequest(request: string): RequestClaims {
    const claims = this.open<RequestClaims>("request", request);
    if (!claims) {
      throw new OAuthError(
        "invalid_request",
        "This sign-in request has expired. Start again from your app.",
      );
    }
    return claims;
  }

  private acceptsResource(resource: string): boolean {
    const issuer = this.options.issuer;
    return [this.resource, `${this.resource}/`, issuer, `${issuer}/`].includes(resource);
  }

  /** RFC 9207: every authorization response names the issuer. */
  private redirectWith(uri: string, params: Record<string, string>): string {
    const url = new URL(uri);
    for (const [key, value] of Object.entries({ ...params, iss: this.options.issuer })) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  }

  private wasUsed(jti: string): boolean {
    return this.used.has(jti);
  }

  private markUsed(jti: string, expiresAt: number): void {
    const now = this.now();
    if (this.used.size > 10_000) {
      for (const [key, until] of this.used) {
        if (until < now) {
          this.used.delete(key);
        }
      }
    }
    this.used.set(jti, expiresAt);
  }

  private sign(kind: keyof typeof PREFIX, claims: object): string {
    const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const head = `${PREFIX[kind]}${body}`;
    return `${head}.${this.mac(head)}`;
  }

  private open<T extends object>(kind: keyof typeof PREFIX, token: string): T | null {
    if (!token.startsWith(PREFIX[kind]) || token.length > 8000) {
      return null;
    }
    const dot = token.lastIndexOf(".");
    if (dot < 0) {
      return null;
    }
    const head = token.slice(0, dot);
    const expected = Buffer.from(this.mac(head));
    const given = Buffer.from(token.slice(dot + 1));
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return null;
    }
    try {
      const claims = JSON.parse(
        Buffer.from(head.slice(PREFIX[kind].length), "base64url").toString("utf8"),
      ) as T & { exp?: number };
      if (typeof claims.exp === "number" && claims.exp < this.now()) {
        return null;
      }
      return claims;
    } catch {
      return null;
    }
  }

  private mac(value: string): string {
    return createHmac("sha256", this.options.secret).update(value).digest("base64url");
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

/** The connected apps a person has allowed, newest first. */
export async function listConnections(platform: Platform, principal: Principal) {
  const grants = await platform.grants.listForUser(principal.userId);
  return grants
    .filter((grant) => grant.revokedAt === null)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map((grant) => ({
      clientId: grant.clientId,
      name: clientName(grant.clientId),
      permissions: grant.permissions,
      connectedAt: grant.createdAt,
      lastUsedAt: grant.lastSeenAt,
    }));
}

/** Disconnect an app: its grant is revoked, so every token it holds stops working. */
export async function disconnect(platform: Platform, principal: Principal, clientId: string) {
  const grant = await platform.grants.getActive(principal.userId, clientId);
  if (grant) {
    await platform.grants.upsert({ ...grant, revokedAt: platform.now() });
  }
  return { clientId, disconnected: grant !== null };
}

/** A registered client's id carries its name after the first dot. */
export function clientName(clientId: string): string {
  const dot = clientId.indexOf(".");
  if (dot < 0) {
    return clientId;
  }
  try {
    return Buffer.from(clientId.slice(dot + 1), "base64url").toString("utf8") || clientId;
  } catch {
    return clientId;
  }
}

function parseScope(scope: string | undefined): Permission[] {
  const asked = (scope ?? "").split(/\s+/).filter(Boolean);
  const known = allPermissions.filter((permission) => asked.includes(permission));
  return known.length > 0 ? known : [...allPermissions];
}

function s256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** https anywhere, or http on this computer for apps that listen on a loopback port. */
export function validRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) {
    return false;
  }
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

/** Exact match, except that a loopback redirect may use any port (RFC 8252 §7.3). */
function redirectMatches(registered: string, given: string): boolean {
  if (registered === given) {
    return true;
  }
  if (!validRedirectUri(given)) {
    return false;
  }
  const a = new URL(registered);
  const b = new URL(given);
  return (
    a.protocol === "http:" &&
    b.protocol === "http:" &&
    isLoopbackHost(a.hostname) &&
    isLoopbackHost(b.hostname) &&
    a.pathname === b.pathname &&
    a.search === b.search
  );
}
