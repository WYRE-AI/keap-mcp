import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { resolveHttpConfig, s2sSecretProblem, startHttpServer, StartupError } from '../http.js';
import { resetGatewayLock } from '../config.js';
import { resetToolsets } from '../tools/index.js';
import { FAKE_API_KEY, FAKE_S2S_SECRET, jsonResponse, mockKeap, route, s2sHeader } from './helpers.js';

afterEach(async () => {
  vi.unstubAllGlobals();
  resetGatewayLock();
  resetToolsets();
  for (const k of [
    'KEAP_API_KEY',
    'KEAP_BASE_URL',
    'AUTH_MODE',
    'CONDUIT_S2S_SECRET',
    'MCP_ALLOW_INSECURE_DEV',
    'MCP_HTTP_HOST',
    'MCP_HTTP_PORT',
    'KEAP_TOOL_TIERS',
  ]) {
    delete process.env[k];
  }
});

describe('resolveHttpConfig', () => {
  it('refuses empty or placeholder S2S secrets', () => {
    expect(() => resolveHttpConfig({ AUTH_MODE: 'gateway' })).toThrow(StartupError);
    expect(() => resolveHttpConfig({ AUTH_MODE: 'gateway', CONDUIT_S2S_SECRET: 'changeme' })).toThrow(/placeholder/);
    expect(s2sSecretProblem('aaaa'.repeat(10))).toMatch(/repeated|few distinct/);
  });

  it('AUTH_MODE=env refuses to start without KEAP_API_KEY', () => {
    expect(() =>
      resolveHttpConfig({ AUTH_MODE: 'env', CONDUIT_S2S_SECRET: FAKE_S2S_SECRET })
    ).toThrow(/KEAP_API_KEY/);
  });

  it('accepts a strong secret and gateway mode', () => {
    const cfg = resolveHttpConfig({
      AUTH_MODE: 'gateway',
      CONDUIT_S2S_SECRET: FAKE_S2S_SECRET,
      MCP_HTTP_PORT: '18080',
    });
    expect(cfg.authMode).toBe('gateway');
    expect(cfg.port).toBe(18080);
    expect(cfg.host).toBe('127.0.0.1');
  });
});

describe('HTTP server', () => {
  it('serves /health without auth and rejects /mcp without S2S', async () => {
    const server = await startHttpServer({
      s2sSecret: FAKE_S2S_SECRET,
      host: '127.0.0.1',
      port: 0,
      authMode: 'gateway',
      allowedHosts: null,
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('expected TCP address');
    const base = `http://127.0.0.1:${addr.port}`;

    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok', mode: 'gateway' });

    const mcp = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(mcp.status).toBe(401);

    server.close();
  });

  it('accepts gateway credentials and lists tools', async () => {
    mockKeap([route('GET', '/crm/rest/v2/contacts', () => jsonResponse({ contacts: [] }))]);
    process.env.KEAP_TOOL_TIERS = 'read,write';

    const server = await startHttpServer({
      s2sSecret: FAKE_S2S_SECRET,
      host: '127.0.0.1',
      port: 0,
      authMode: 'gateway',
      allowedHosts: null,
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('expected TCP address');
    const base = `http://127.0.0.1:${addr.port}`;

    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'x-gateway-s2s': s2sHeader(),
        'x-keap-api-key': FAKE_API_KEY,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result?: { tools?: Array<{ name: string }> } };
    const names = body.result?.tools?.map((t) => t.name) ?? [];
    expect(names).toContain('keap_list_contacts');
    expect(names).not.toContain('keap_delete_contact');

    // S2S HMAC must be keyed with the configured secret
    const bad = createHmac('sha256', 'wrong-secret-xxxxxxxxxxxxxxxxxxxx').update('t=1').digest('hex');
    const badRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gateway-s2s': `t=1,v1=${bad}`,
        'x-keap-api-key': FAKE_API_KEY,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(badRes.status).toBe(401);

    server.close();
  });
});
