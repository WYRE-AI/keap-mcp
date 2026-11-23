/**
 * Keap credentials. v1 ships Personal Access Tokens / Service Account Keys
 * (`api_key`). The `oauth` variant is reserved so a Keap OAuth2 app can be
 * added later without rewriting the client — callers already go through
 * `authHeaders()`.
 *
 * PAT/SAK docs (X-Keap-API-Key):
 * https://help.infusionsoft.com/hc/en-us/articles/44637898916493-Create-API-Keys-for-Third-Party-Integrations
 *
 * OAuth2 uses Authorization: Bearer (not implemented in this release).
 */
export type KeapCredentials =
  | { kind: 'api_key'; apiKey: string; baseUrl: string }
  | { kind: 'oauth'; accessToken: string; baseUrl: string };

export class ArgumentError extends Error {}

/** Thrown when Keap rejects the credential (HTTP 401/403). */
export class KeapAuthError extends Error {}

/** Thrown when Keap rate-limits the request (HTTP 429). */
export class KeapRateLimitError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
  }
}

/** Thrown when Keap returns 404 for a resource. */
export class KeapNotFoundError extends Error {}

/** Thrown for any other non-2xx / unexpected vendor response. */
export class KeapApiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
  }
}

/** Thrown when a base URL fails the host allowlist / SSRF checks. */
export class UnsafeBaseUrlError extends Error {}
