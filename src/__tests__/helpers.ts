import { createHmac } from 'node:crypto';
import { vi } from 'vitest';
import type { CallToolResult } from '../tools/types.js';
import type { KeapCredentials } from '../types.js';

/**
 * Every fake credential used by the test suite lives here. .gitleaks.toml
 * allowlists these exact strings and nothing broader.
 */
export const FAKE_BASE_URL = 'https://api.infusionsoft.com';
export const FAKE_API_KEY = 'test-keap-api-key-not-real-9f8e7d';
export const FAKE_OAUTH_TOKEN = 'test-keap-oauth-token-not-real-1';
export const FAKE_S2S_SECRET = 'test-s2s-7Hq2Lw9Zr4Kx8Mv3Nb6Pc1Td5Fg0Yj';

export const CREDS: KeapCredentials = { kind: 'api_key', apiKey: FAKE_API_KEY, baseUrl: FAKE_BASE_URL };

export function textOf(result: CallToolResult): string {
  const block = result.content?.[0];
  if (!block || block.type !== 'text') throw new Error(`Expected text content, got ${JSON.stringify(block)}`);
  return block.text;
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

export interface RecordedCall {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: string | undefined;
}

type Route = (call: RecordedCall) => Response | undefined | Promise<Response | undefined>;

/**
 * Installs a fetch stub that routes Keap REST calls. Unmatched requests fail
 * the test loudly with a 599.
 */
export function mockKeap(routes: Route[] = []) {
  const calls: RecordedCall[] = [];
  const realFetch = globalThis.fetch.bind(globalThis);
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    // Pass through non-Keap URLs so HTTP-server tests can call their own listener.
    if (!url.pathname.startsWith('/crm/rest/v2') && url.hostname !== 'api.infusionsoft.com' && url.hostname !== 'api.keap.com') {
      return realFetch(input, init);
    }
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const body = init?.body === undefined || init.body === null ? undefined : String(init.body);
    const call: RecordedCall = { method: init?.method ?? 'GET', url, headers, body };
    calls.push(call);
    for (const route of routes) {
      const res = await route(call);
      if (res) return res;
    }
    return new Response(`unmatched ${call.method} ${url.pathname}`, { status: 599 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export function route(method: string, pathname: string | RegExp, respond: (call: RecordedCall) => Response): Route {
  return (call) => {
    if (call.method !== method) return undefined;
    const match = typeof pathname === 'string' ? call.url.pathname === pathname : pathname.test(call.url.pathname);
    return match ? respond(call) : undefined;
  };
}

export function s2sHeader(secret: string = FAKE_S2S_SECRET, t = Math.floor(Date.now() / 1000)): string {
  const v1 = createHmac('sha256', secret).update(`t=${t}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

export function useEnvCreds(): void {
  process.env.KEAP_API_KEY = FAKE_API_KEY;
  process.env.KEAP_BASE_URL = FAKE_BASE_URL;
}
