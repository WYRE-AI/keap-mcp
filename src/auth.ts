import type { KeapCredentials } from './types.js';

/**
 * Builds the HTTP auth headers for a Keap credential.
 *
 * PAT / Service Account Key → `X-Keap-API-Key` (Keap's documented header for
 * API keys):
 * https://help.infusionsoft.com/hc/en-us/articles/44637898916493-Create-API-Keys-for-Third-Party-Integrations
 *
 * OAuth2 access tokens → `Authorization: Bearer` (reserved for a future
 * Keap OAuth2 app; not used by the current env/gateway credential path).
 */
export function authHeaders(creds: KeapCredentials): Record<string, string> {
  switch (creds.kind) {
    case 'api_key':
      return { 'X-Keap-API-Key': creds.apiKey };
    case 'oauth':
      return { Authorization: `Bearer ${creds.accessToken}` };
    default: {
      const _exhaustive: never = creds;
      throw new Error(`Unhandled Keap credential kind: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

/** Secret material that must never appear in tool output or logs. */
export function credentialSecrets(creds: KeapCredentials): string[] {
  switch (creds.kind) {
    case 'api_key':
      return [creds.apiKey];
    case 'oauth':
      return [creds.accessToken];
    default: {
      const _exhaustive: never = creds;
      throw new Error(`Unhandled Keap credential kind: ${JSON.stringify(_exhaustive)}`);
    }
  }
}
