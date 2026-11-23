import { AsyncLocalStorage } from 'node:async_hooks';
import { authHeaders } from './auth.js';
import { allowBaseUrlOverride, isGatewayMode, maxUpstreamBytes, requestTimeoutMs } from './config.js';
import { DEFAULT_KEAP_BASE_URL, normalizeBaseUrl } from './base-url.js';
import { redactText, truncate } from './redact.js';
import {
  ArgumentError,
  KeapApiError,
  KeapAuthError,
  KeapNotFoundError,
  KeapRateLimitError,
  UnsafeBaseUrlError,
} from './types.js';
import type { KeapCredentials } from './types.js';
import { assertSafePathSegment } from './validate.js';

/**
 * Request-scoped credentials. In gateway mode the HTTP layer opens a context
 * per request with runWithCredentials(); there is no fallback to the process
 * environment. In stdio/env mode, KEAP_API_KEY is read from the environment
 * on each call and never written back.
 */
const credStore = new AsyncLocalStorage<KeapCredentials>();

export function runWithCredentials<T>(creds: KeapCredentials, fn: () => T): T {
  return credStore.run(creds, fn);
}

export class MissingCredentialsError extends Error {}

export function resolveCredentials(): KeapCredentials {
  const scoped = credStore.getStore();
  if (scoped) return scoped;
  if (isGatewayMode()) {
    throw new MissingCredentialsError(
      'No Keap credentials on this request. Gateway mode requires the X-Keap-Api-Key header.'
    );
  }
  const apiKey = process.env.KEAP_API_KEY?.trim();
  if (!apiKey) {
    throw new MissingCredentialsError(
      'No Keap credentials configured. Set KEAP_API_KEY to a Personal Access Token or Service Account Key (Keap Settings > API).'
    );
  }
  const baseUrl = normalizeBaseUrl(process.env.KEAP_BASE_URL, { allowOverride: allowBaseUrlOverride() });
  return { kind: 'api_key', apiKey, baseUrl };
}

/** A pre-validated path fragment inserted verbatim by `path`. */
export class RawSegment {
  constructor(readonly value: string) {}
}

/**
 * Tagged template for endpoint paths under /crm/rest/v2. Every interpolated
 * value must be a single safe path segment and is percent-encoded.
 */
export function path(strings: TemplateStringsArray, ...values: Array<string | RawSegment>): string {
  let out = strings[0];
  values.forEach((value, i) => {
    out += value instanceof RawSegment ? value.value : encodeURIComponent(assertSafePathSegment(String(value)));
    out += strings[i + 1];
  });
  return out;
}

export type QueryValue = string | number | boolean | undefined | readonly string[];

export interface KeapRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Path under /crm/rest/v2, beginning with /. */
  path: string;
  query?: Record<string, QueryValue>;
  json?: unknown;
}

function buildUrl(creds: KeapCredentials, req: KeapRequest): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query ?? {})) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) qs.append(key, item);
    } else {
      qs.append(key, String(value));
    }
  }
  const q = qs.toString();
  const base = creds.baseUrl.replace(/\/+$/, '') || DEFAULT_KEAP_BASE_URL;
  return `${base}/crm/rest/v2${req.path}${q ? `?${q}` : ''}`;
}

async function readBoundedText(res: Response, maxBytes: number, where: string): Promise<string> {
  const tooLarge = () =>
    new KeapApiError(`Keap response for ${where} exceeded ${maxBytes} bytes; narrow the query with filter, page_size, or page_token.`);
  const declared = Number.parseInt(res.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function send(creds: KeapCredentials, req: KeapRequest): Promise<Response> {
  const headers: Record<string, string> = {
    ...authHeaders(creds),
    Accept: 'application/json',
  };
  let body: string | undefined;
  if (req.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(req.json);
  }
  try {
    return await fetch(buildUrl(creds, req), {
      method: req.method ?? 'GET',
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(requestTimeoutMs()),
    });
  } catch (err) {
    if (err instanceof UnsafeBaseUrlError || err instanceof KeapApiError) throw err;
    const name = (err as Error).name;
    const where = `${req.method ?? 'GET'} ${req.path}`;
    if (name === 'TimeoutError') throw new KeapApiError(`Keap did not respond in time (${where}).`);
    if (name === 'AbortError') throw new KeapApiError(`Request cancelled by the client (${where}).`);
    throw new KeapApiError(`Could not reach Keap (${name}).`);
  }
}

const ERROR_BODY_MAX_BYTES = 64 * 1024;

async function errorDetail(res: Response, creds: KeapCredentials): Promise<string> {
  const text = await readBoundedText(res, ERROR_BODY_MAX_BYTES, 'an error response').catch(() => '');
  if (!text) return '';
  const secrets = creds.kind === 'api_key' ? [creds.apiKey] : [creds.accessToken];
  return ` ${truncate(redactText(text, secrets), 1500)}`;
}

async function discard(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => undefined);
}

/** Sends one request to Keap REST v2. Returns parsed JSON or null for empty bodies. */
export async function keapRequest(creds: KeapCredentials, req: KeapRequest): Promise<unknown> {
  if (!req.path.startsWith('/')) throw new ArgumentError('Keap request path must begin with "/".');
  const res = await send(creds, req);
  const where = `${req.method ?? 'GET'} ${req.path}`;

  if (res.status >= 300 && res.status < 400) {
    await discard(res);
    throw new KeapApiError(`Keap redirected ${where} (HTTP ${res.status}); refusing to follow.`, res.status);
  }
  if (res.status === 401 || res.status === 403) {
    throw new KeapAuthError(`Keap rejected the request for ${where} (HTTP ${res.status}).${await errorDetail(res, creds)}`);
  }
  if (res.status === 404) {
    await discard(res);
    throw new KeapNotFoundError(`Keap returned 404 for ${where}: object not found.`);
  }
  if (res.status === 429) {
    await discard(res);
    const n = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
    throw new KeapRateLimitError(`Keap rate-limited ${where} (HTTP 429).`, Number.isFinite(n) ? n : undefined);
  }
  if (!res.ok) {
    throw new KeapApiError(`Keap ${where} failed (HTTP ${res.status}).${await errorDetail(res, creds)}`, res.status);
  }

  const text = await readBoundedText(res, maxUpstreamBytes(), where);
  if (!text) return null;
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('json') || text.startsWith('{') || text.startsWith('[')) {
    try {
      return JSON.parse(text);
    } catch {
      throw new KeapApiError(`Keap returned malformed JSON for ${where}.`);
    }
  }
  return text;
}
