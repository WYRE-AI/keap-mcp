import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { resolveHttpConfig, s2sSecretProblem, startHttpServer, StartupError } from '../http.js';
import { resetGatewayLock, TOOL_TIERS_HEADER } from '../config.js';
import { resetToolsets } from '../tools/index.js';
import { FAKE_API_KEY, FAKE_S2S_SECRET, s2sHeader } from './helpers.js';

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
    'KEAP_ALLOW_BASE_URL_OVERRIDE',
    'NODE_ENV',
  ]) {
    delete process.env[k];
  }
});

async function listenGateway(opts: { tiers?: string } = {}) {
  if (opts.tiers) process.env.KEAP_TOOL_TIERS = opts.tiers;
  else process.env.KEAP_TOOL_TIERS = 'read,write';
  resetToolsets();
  const server = await startHttpServer({
    s2sSecret: FAKE_S2S_SECRET,
    host: '127.0.0.1',
    port: 0,
    authMode: 'gateway',
    allowedHosts: null,
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('expected TCP address');
  return { server, base: `http://127.0.0.1:${addr.port}` };
}

function mcpHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'x-gateway-s2s': s2sHeader(),
    'x-keap-api-key': FAKE_API_KEY,
    ...extra,
  };
}

describe('resolveHttpConfig', () => {
  it('refuses empty or placeholder S2S secrets', () => {
    expect(() => resolveHttpConfig({ AUTH_MODE: 'gateway' })).toThrow(StartupError);
    expect(() => resolveHttpConfig({ AUTH_MODE: 'gateway', CONDUIT_S2S_SECRET: 'changeme' })).toThrow(/placeholder/);
    expect(s2sSecretProblem('aaaa'.repeat(10))).toMatch(/repeated|few distinct/);
  });

  it('AUTH_MODE=env refuses to start without KEAP_API_KEY', () => {
    expect(() => resolveHttpConfig({ AUTH_MODE: 'env', CONDUIT_S2S_SECRET: FAKE_S2S_SECRET })).toThrow(/KEAP_API_KEY/);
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

  it('refuses KEAP_ALLOW_BASE_URL_OVERRIDE in production', () => {
    expect(() =>
      resolveHttpConfig({
        AUTH_MODE: 'gateway',
        CONDUIT_S2S_SECRET: FAKE_S2S_SECRET,
        KEAP_ALLOW_BASE_URL_OVERRIDE: '1',
        NODE_ENV: 'production',
        MCP_HTTP_HOST: '127.0.0.1',
      })
    ).toThrow(/KEAP_ALLOW_BASE_URL_OVERRIDE.*production/);
  });

  it('refuses KEAP_ALLOW_BASE_URL_OVERRIDE when bind is not loopback', () => {
    expect(() =>
      resolveHttpConfig({
        AUTH_MODE: 'gateway',
        CONDUIT_S2S_SECRET: FAKE_S2S_SECRET,
        KEAP_ALLOW_BASE_URL_OVERRIDE: '1',
        NODE_ENV: 'development',
        MCP_HTTP_HOST: '0.0.0.0',
      })
    ).toThrow(/loopback/);
  });

  it('refuses MCP_ALLOW_INSECURE_DEV in production', () => {
    expect(() =>
      resolveHttpConfig({
        AUTH_MODE: 'gateway',
        MCP_ALLOW_INSECURE_DEV: '1',
        NODE_ENV: 'production',
      })
    ).toThrow(/MCP_ALLOW_INSECURE_DEV.*production/);
  });

  it('allows base URL override only on loopback outside production', () => {
    const cfg = resolveHttpConfig({
      AUTH_MODE: 'gateway',
      CONDUIT_S2S_SECRET: FAKE_S2S_SECRET,
      KEAP_ALLOW_BASE_URL_OVERRIDE: '1',
      NODE_ENV: 'development',
      MCP_HTTP_HOST: '127.0.0.1',
    });
    expect(cfg.host).toBe('127.0.0.1');
  });

  it('defaults the Host allowlist to loopback names when S2S is disabled', () => {
    const cfg = resolveHttpConfig({ AUTH_MODE: 'env', KEAP_API_KEY: FAKE_API_KEY, MCP_ALLOW_INSECURE_DEV: '1' });
    expect([...(cfg.allowedHosts ?? [])].sort()).toEqual(['127.0.0.1', '::1', 'localhost']);
    const explicit = resolveHttpConfig({
      AUTH_MODE: 'env',
      KEAP_API_KEY: FAKE_API_KEY,
      MCP_ALLOW_INSECURE_DEV: '1',
      MCP_ALLOWED_HOSTS: 'dev.example',
    });
    expect([...(explicit.allowedHosts ?? [])]).toEqual(['dev.example']);
  });
});

describe('HTTP server', () => {
  it('serves /health without auth and rejects /mcp without S2S', async () => {
    const { server, base } = await listenGateway();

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

  it('rejects a correctly signed but stale or future S2S timestamp', async () => {
    const { server, base } = await listenGateway();
    const now = Math.floor(Date.now() / 1000);

    for (const t of [now - 330, now + 330]) {
      const v1 = createHmac('sha256', FAKE_S2S_SECRET).update(`t=${t}`).digest('hex');
      const res = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-gateway-s2s': `t=${t},v1=${v1}`,
          'x-keap-api-key': FAKE_API_KEY,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(res.status, `t=${t}`).toBe(401);
    }

    server.close();
  });

  it('rejects a fresh timestamp signed with the wrong key', async () => {
    const { server, base } = await listenGateway();
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', 'wrong-secret-xxxxxxxxxxxxxxxxxxxx').update(`t=${t}`).digest('hex');
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gateway-s2s': `t=${t},v1=${v1}`,
        'x-keap-api-key': FAKE_API_KEY,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
    server.close();
  });

  it('returns 401 when X-Keap-Api-Key is missing in gateway mode', async () => {
    const { server, base } = await listenGateway();
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'x-gateway-s2s': s2sHeader(),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/X-Keap-Api-Key/) });
    server.close();
  });

  it('returns 400 for a non-allowlisted or http X-Keap-Base-Url', async () => {
    const { server, base } = await listenGateway();

    for (const bad of ['http://169.254.169.254', 'https://evil.example.net', 'http://api.infusionsoft.com']) {
      const res = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: mcpHeaders({ 'x-keap-base-url': bad }),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(res.status, bad).toBe(400);
      expect(await res.json()).toMatchObject({ error: expect.stringMatching(/X-Keap-Base-Url|not allowed|https/i) });
    }

    server.close();
  });

  it('narrows tools via X-Conduit-Tool-Tiers and never widens', async () => {
    const { server, base } = await listenGateway({ tiers: 'read,write' });

    const list = async (tiersHeader?: string) => {
      const headers = mcpHeaders();
      if (tiersHeader !== undefined) headers[TOOL_TIERS_HEADER] = tiersHeader;
      const res = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { result?: { tools?: Array<{ name: string }> } };
      return body.result?.tools?.map((t) => t.name) ?? [];
    };

    const readOnly = await list('read');
    expect(readOnly).toHaveLength(16);
    expect(readOnly.every((n) => !n.includes('create') && !n.includes('delete') && !n.includes('apply'))).toBe(true);

    expect(await list('')).toHaveLength(0);
    expect(await list('admin')).toHaveLength(0); // cannot widen to admin
    expect(await list('nope')).toHaveLength(0);

    const callHidden = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: mcpHeaders({ [TOOL_TIERS_HEADER]: 'read' }),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'keap_create_contact', arguments: { contact: { given_name: 'x' } } },
      }),
    });
    expect(callHidden.status).toBe(200);
    const callBody = (await callHidden.json()) as { result?: { isError?: boolean; content?: Array<{ text: string }> } };
    expect(callBody.result?.isError).toBe(true);
    expect(callBody.result?.content?.[0]?.text).toMatch(/Unknown tool: keap_create_contact/);

    server.close();
  });

  it('accepts gateway credentials and lists default tools', async () => {
    const { server, base } = await listenGateway();
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: mcpHeaders(),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result?: { tools?: Array<{ name: string }> } };
    const names = body.result?.tools?.map((t) => t.name) ?? [];
    expect(names).toHaveLength(20); // 16 read + 4 write
    expect(names).toContain('keap_list_contacts');
    expect(names).not.toContain('keap_delete_contact');
    expect(names).not.toContain('keap_apply_tags');
    server.close();
  });
});
