import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIERS, parseToolTiers } from '../config.js';
import { ALL_TOOL_DEFS, buildToolset, pickDeclaredArgs } from '../tools/index.js';
import { FAKE_API_KEY, mockKeap, route, textOf, useEnvCreds, jsonResponse } from './helpers.js';

const count = (tier: string) => ALL_TOOL_DEFS.filter((d) => d.tier === tier).length;

afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ['KEAP_API_KEY', 'KEAP_BASE_URL', 'AUTH_MODE']) delete process.env[k];
});

describe('tool tiers', () => {
  it('pins the tier counts', () => {
    expect({ read: count('read'), write: count('write'), admin: count('admin') }).toEqual({
      read: 16,
      write: 4,
      admin: 6,
    });
  });

  it('defaults to read+write and never enables admin implicitly', () => {
    expect([...parseToolTiers(undefined)].sort()).toEqual([...DEFAULT_TIERS].sort());
    expect([...parseToolTiers('  ')].sort()).toEqual([...DEFAULT_TIERS].sort());
    const names = buildToolset(parseToolTiers(undefined)).tools.map((t) => t.name);
    expect(names).toHaveLength(20);
    expect(names).not.toContain('keap_delete_contact');
    expect(names).not.toContain('keap_create_tag');
    expect(names).not.toContain('keap_apply_tags');
    expect(names).not.toContain('keap_remove_tags');
  });

  it('read-only deployments expose only read tools', () => {
    const ts = buildToolset(parseToolTiers('read'));
    expect(ts.tools).toHaveLength(16);
    expect(ts.tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it('admin appears only when named', () => {
    expect(buildToolset(parseToolTiers('read,write,admin')).tools).toHaveLength(26);
  });

  it('rejects unknown tier names', () => {
    expect(() => parseToolTiers('read,admn')).toThrow(/Invalid KEAP_TOOL_TIERS/);
  });

  it('a disabled tool is indistinguishable from an unknown one', async () => {
    const ts = buildToolset(parseToolTiers(undefined));
    const res = await ts.dispatch('keap_delete_contact', { contact_id: '1', confirm: true });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe('Error: Unknown tool: keap_delete_contact');
  });

  it('every tool is keap_-prefixed, unique, and annotated consistently with its tier', () => {
    const names = ALL_TOOL_DEFS.map((d) => d.tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const d of ALL_TOOL_DEFS) {
      expect(d.tool.name).toMatch(/^keap_[a-z_]+$/);
      if (d.tier === 'read') expect(d.tool.annotations?.readOnlyHint).toBe(true);
      else expect(d.tool.annotations?.readOnlyHint).toBe(false);
      if (d.tier === 'admin') {
        expect(d.tool.annotations?.destructiveHint).toBe(true);
        expect(d.tool.description).toMatch(/^⚠ (DESTRUCTIVE|HIGH-IMPACT)/);
        expect(d.tool.inputSchema.required).toContain('confirm');
      }
    }
  });

  it('admin tools refuse to run without confirm:true and never reach Keap', async () => {
    useEnvCreds();
    const keap = mockKeap();
    const ts = buildToolset(parseToolTiers('read,write,admin'));
    const res = await ts.dispatch('keap_delete_contact', { contact_id: '5' });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/"confirm": true/);
    const res2 = await ts.dispatch('keap_delete_contact', { contact_id: '5', confirm: 'yes' });
    expect(res2.isError).toBe(true);
    expect(keap.calls).toHaveLength(0);
  });
});

describe('argument forwarding', () => {
  it('drops undeclared arguments before the handler runs', () => {
    const tool = ALL_TOOL_DEFS.find((d) => d.tool.name === 'keap_get_contact')!.tool;
    expect(
      pickDeclaredArgs(tool, { contact_id: '1', __proto__: { x: 1 }, baseUrl: 'https://evil.example.net', extra: 2 })
    ).toEqual({ contact_id: '1' });
    expect(pickDeclaredArgs(tool, ['nope'])).toEqual({});
  });

  it('an undeclared path-ish argument cannot alter the request', async () => {
    useEnvCreds();
    const keap = mockKeap([
      route('GET', '/crm/rest/v2/contacts/3', () => jsonResponse({ id: '3', given_name: 'Ada' })),
    ]);
    const ts = buildToolset(parseToolTiers('read'));
    const res = await ts.dispatch('keap_get_contact', { contact_id: '3', path: '/crm/rest/v2/users', filter: 'x' });
    expect(res.isError).toBeFalsy();
    expect(keap.calls.map((c) => c.url.pathname)).toEqual(['/crm/rest/v2/contacts/3']);
    expect(keap.calls[0].url.search).toBe('');
  });
});

describe('credentials', () => {
  it('missing credentials yield isError', async () => {
    const res = await buildToolset(parseToolTiers(undefined)).dispatch('keap_list_contacts', {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/No Keap credentials configured/);
  });

  it('gateway mode never falls back to KEAP_API_KEY env vars', async () => {
    useEnvCreds();
    process.env.AUTH_MODE = 'gateway';
    const keap = mockKeap();
    const res = await buildToolset(parseToolTiers(undefined)).dispatch('keap_list_contacts', {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/Gateway mode requires the X-Keap-Api-Key/);
    expect(keap.calls).toHaveLength(0);
  });

  it('sends X-Keap-API-Key for api_key credentials', async () => {
    useEnvCreds();
    const keap = mockKeap([
      route('GET', '/crm/rest/v2/contacts', (c) => {
        expect(c.headers['x-keap-api-key']).toBe(FAKE_API_KEY);
        expect(c.headers.authorization).toBeUndefined();
        return jsonResponse({ contacts: [] });
      }),
    ]);
    const res = await buildToolset(parseToolTiers('read')).dispatch('keap_list_contacts', {});
    expect(res.isError).toBeFalsy();
    expect(keap.calls).toHaveLength(1);
  });
});
