import { describe, expect, it, vi, afterEach } from 'vitest';
import { authHeaders, credentialSecrets } from '../auth.js';
import { normalizeBaseUrl, DEFAULT_KEAP_BASE_URL } from '../base-url.js';
import { keapRequest, path, runWithCredentials, resolveCredentials, MissingCredentialsError } from '../client.js';
import { lockGatewayMode, resetGatewayLock } from '../config.js';
import type { KeapCredentials } from '../types.js';
import { FAKE_API_KEY, FAKE_BASE_URL, FAKE_OAUTH_TOKEN, jsonResponse, mockKeap, route, useEnvCreds } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
  resetGatewayLock();
  delete process.env.KEAP_API_KEY;
  delete process.env.KEAP_BASE_URL;
  delete process.env.AUTH_MODE;
  delete process.env.KEAP_ALLOW_BASE_URL_OVERRIDE;
});

describe('authHeaders', () => {
  it('uses X-Keap-API-Key for PAT/SAK credentials', () => {
    const creds: KeapCredentials = { kind: 'api_key', apiKey: FAKE_API_KEY, baseUrl: FAKE_BASE_URL };
    expect(authHeaders(creds)).toEqual({ 'X-Keap-API-Key': FAKE_API_KEY });
    expect(credentialSecrets(creds)).toEqual([FAKE_API_KEY]);
  });

  it('uses Authorization Bearer for the reserved oauth variant', () => {
    const creds: KeapCredentials = { kind: 'oauth', accessToken: FAKE_OAUTH_TOKEN, baseUrl: FAKE_BASE_URL };
    expect(authHeaders(creds)).toEqual({ Authorization: `Bearer ${FAKE_OAUTH_TOKEN}` });
  });
});

describe('normalizeBaseUrl', () => {
  it('defaults to the hosted Keap API', () => {
    expect(normalizeBaseUrl(undefined)).toBe(DEFAULT_KEAP_BASE_URL);
    expect(normalizeBaseUrl('')).toBe(DEFAULT_KEAP_BASE_URL);
    expect(normalizeBaseUrl('https://api.infusionsoft.com/')).toBe('https://api.infusionsoft.com');
  });

  it('rejects placeholders and non-Keap hosts without override', () => {
    expect(() => normalizeBaseUrl('https://example.com')).toThrow(/placeholder|not allowed/i);
    expect(() => normalizeBaseUrl('https://evil.example.net')).toThrow(/not allowed/);
  });

  it('allows mock hosts only with allowOverride', () => {
    expect(normalizeBaseUrl('http://127.0.0.1:9999', { allowOverride: true })).toBe('http://127.0.0.1:9999');
  });
});

describe('client', () => {
  it('builds safe paths and encodes segments', () => {
    expect(path`/contacts/${'12'}/notes/${'3'}`).toBe('/contacts/12/notes/3');
    expect(() => path`/contacts/${'../users'}`).toThrow(/path segment/);
  });

  it('resolveCredentials reads env in env mode and ALS in gateway mode', () => {
    useEnvCreds();
    const envCreds = resolveCredentials();
    expect(envCreds).toEqual({ kind: 'api_key', apiKey: FAKE_API_KEY, baseUrl: FAKE_BASE_URL });

    lockGatewayMode();
    expect(() => resolveCredentials()).toThrow(MissingCredentialsError);

    const scoped: KeapCredentials = { kind: 'api_key', apiKey: 'scoped-key-aaaaaaaa', baseUrl: FAKE_BASE_URL };
    const got = runWithCredentials(scoped, () => resolveCredentials());
    expect(got).toEqual(scoped);
  });

  it('keapRequest maps status codes and refuses redirects', async () => {
    useEnvCreds();
    const creds = resolveCredentials();

    mockKeap([route('GET', '/crm/rest/v2/contacts/1', () => new Response(null, { status: 302, headers: { Location: 'https://evil.test' } }))]);
    await expect(keapRequest(creds, { path: '/contacts/1' })).rejects.toThrow(/redirected/);

    mockKeap([route('GET', '/crm/rest/v2/contacts/2', () => new Response('nope', { status: 404 }))]);
    await expect(keapRequest(creds, { path: '/contacts/2' })).rejects.toThrow(/404/);

    mockKeap([route('GET', '/crm/rest/v2/contacts', () => jsonResponse({ contacts: [{ id: '9' }] }))]);
    await expect(keapRequest(creds, { path: '/contacts' })).resolves.toEqual({ contacts: [{ id: '9' }] });
  });

  it('write helpers hit the documented Keap endpoints', async () => {
    useEnvCreds();
    const creds = resolveCredentials();
    const keap = mockKeap([
      route('POST', '/crm/rest/v2/tags/7/contacts:applyTags', (c) => {
        expect(JSON.parse(c.body!)).toEqual({ contact_ids: ['1', '2'] });
        return jsonResponse({ success: true });
      }),
      route('POST', '/crm/rest/v2/contacts', () => jsonResponse({ id: '42' })),
      route('POST', '/crm/rest/v2/contacts/42/notes', () => jsonResponse({ id: 'n1' })),
    ]);

    await keapRequest(creds, {
      method: 'POST',
      path: path`/tags/${'7'}/contacts:applyTags`,
      json: { contact_ids: ['1', '2'] },
    });
    await keapRequest(creds, { method: 'POST', path: '/contacts', json: { given_name: 'Ada' } });
    await keapRequest(creds, { method: 'POST', path: path`/contacts/${'42'}/notes`, json: { title: 'hi' } });
    expect(keap.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      'POST /crm/rest/v2/tags/7/contacts:applyTags',
      'POST /crm/rest/v2/contacts',
      'POST /crm/rest/v2/contacts/42/notes',
    ]);
  });
});
