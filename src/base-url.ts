import { UnsafeBaseUrlError } from './types.js';

/** Production Keap REST host. Every tenant shares this endpoint. */
export const DEFAULT_KEAP_BASE_URL = 'https://api.infusionsoft.com';

const ALLOWED_HOSTS = new Set(['api.infusionsoft.com', 'api.keap.com']);

const PLACEHOLDER_HOSTS = new Set([
  'example.com',
  'example.org',
  'localhost',
  'your-keap-api.example.com',
  'api.example.com',
]);

/**
 * Normalizes and validates a Keap base URL. Production always uses the
 * hosted Keap API. Overrides are only accepted when `allowOverride` is true
 * (local mocks / unit tests).
 */
export function normalizeBaseUrl(raw: string | undefined, opts: { allowOverride?: boolean } = {}): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_KEAP_BASE_URL;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new UnsafeBaseUrlError('Keap base URL is not a valid URL.');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UnsafeBaseUrlError('Keap base URL must use https:// (or http:// only for local mocks).');
  }

  if (url.username || url.password) {
    throw new UnsafeBaseUrlError('Keap base URL must not include credentials.');
  }

  if (url.search || url.hash) {
    throw new UnsafeBaseUrlError('Keap base URL must not include a query string or fragment.');
  }

  const host = url.hostname.toLowerCase();
  if (PLACEHOLDER_HOSTS.has(host) || host.startsWith('your-') || host.includes('placeholder')) {
    throw new UnsafeBaseUrlError('Keap base URL looks like a placeholder; set a real host or leave it unset.');
  }

  const isAllowedHost = ALLOWED_HOSTS.has(host);
  if (!isAllowedHost) {
    if (!opts.allowOverride) {
      throw new UnsafeBaseUrlError(
        `Keap base URL host "${host}" is not allowed. Use ${DEFAULT_KEAP_BASE_URL} (or enable KEAP_ALLOW_BASE_URL_OVERRIDE=1 for local mocks).`
      );
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new UnsafeBaseUrlError('Overridden Keap base URL must use http:// or https://.');
    }
  } else if (url.protocol !== 'https:') {
    throw new UnsafeBaseUrlError('Keap production API must use https://.');
  }

  // Strip trailing slash and any path; callers append /crm/rest/v2/...
  return `${url.protocol}//${url.host}`;
}
