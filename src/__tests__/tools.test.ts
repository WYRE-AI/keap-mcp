import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseToolTiers } from '../config.js';
import { buildToolset } from '../tools/index.js';
import { jsonResponse, mockKeap, route, textOf, useEnvCreds } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.KEAP_API_KEY;
  delete process.env.KEAP_BASE_URL;
});

describe('tools against mocked Keap', () => {
  it('lists contacts, companies, opportunities, stages, tags, tasks, notes, users', async () => {
    useEnvCreds();
    mockKeap([
      route('GET', '/crm/rest/v2/contacts', () => jsonResponse({ contacts: [{ id: '1' }] })),
      route('GET', '/crm/rest/v2/companies', () => jsonResponse({ companies: [{ id: '2' }] })),
      route('GET', '/crm/rest/v2/opportunities', () => jsonResponse({ opportunities: [{ id: '3' }] })),
      route('GET', '/crm/rest/v2/opportunities/stages', () => jsonResponse({ stages: [{ id: 's1' }] })),
      route('GET', '/crm/rest/v2/tags', () => jsonResponse({ tags: [{ id: 't1' }] })),
      route('GET', '/crm/rest/v2/tasks', () => jsonResponse({ tasks: [{ id: 'k1' }] })),
      route('GET', '/crm/rest/v2/notes', () => jsonResponse({ notes: [{ id: 'n1' }] })),
      route('GET', '/crm/rest/v2/users', () => jsonResponse({ users: [{ id: 'u1' }] })),
    ]);
    const ts = buildToolset(parseToolTiers('read'));
    for (const name of [
      'keap_list_contacts',
      'keap_list_companies',
      'keap_list_opportunities',
      'keap_list_opportunity_stages',
      'keap_list_tags',
      'keap_list_tasks',
      'keap_list_notes',
      'keap_list_users',
    ]) {
      const res = await ts.dispatch(name, {});
      expect(res.isError, name).toBeFalsy();
    }
  });

  it('creates a contact, creates a task and a note; apply_tags stays admin', async () => {
    useEnvCreds();
    const keap = mockKeap([
      route('POST', '/crm/rest/v2/contacts', (c) => {
        expect(JSON.parse(c.body!)).toMatchObject({ given_name: 'Ada' });
        return jsonResponse({ id: '10' });
      }),
      route('POST', '/crm/rest/v2/tags/5/contacts:applyTags', (c) => {
        expect(JSON.parse(c.body!)).toEqual({ contact_ids: ['10'] });
        return jsonResponse({});
      }),
      route('POST', '/crm/rest/v2/tasks', (c) => {
        expect(JSON.parse(c.body!)).toHaveProperty('assigned_to_user_id');
        return jsonResponse({ id: '99' });
      }),
      route('POST', '/crm/rest/v2/contacts/10/notes', (c) => {
        expect(JSON.parse(c.body!)).toEqual({ title: 'Hello', text: 'World' });
        return jsonResponse({ id: 'n9' });
      }),
    ]);
    const writeTs = buildToolset(parseToolTiers('read,write'));

    const created = await writeTs.dispatch('keap_create_contact', { contact: { given_name: 'Ada' } });
    expect(textOf(created)).toMatch(/"id": "10"/);

    const hidden = await writeTs.dispatch('keap_apply_tags', { tag_id: '5', contact_ids: ['10'], confirm: true });
    expect(hidden.isError).toBe(true);
    expect(textOf(hidden)).toBe('Error: Unknown tool: keap_apply_tags');

    const task = await writeTs.dispatch('keap_create_task', {
      task: { title: 'Follow up', contact_id: '10', assigned_to_user_id: '7' },
    });
    expect(textOf(task)).toMatch(/"id": "99"/);

    const note = await writeTs.dispatch('keap_create_note', { contact_id: '10', title: 'Hello', body: 'World' });
    expect(textOf(note)).toMatch(/"id": "n9"/);

    const adminTs = buildToolset(parseToolTiers('read,write,admin'));
    const tagged = await adminTs.dispatch('keap_apply_tags', {
      tag_id: '5',
      contact_ids: ['10'],
      confirm: true,
    });
    expect(tagged.isError).toBeFalsy();

    expect(keap.calls).toHaveLength(4);
  });

  it('redacts the API key from error bodies', async () => {
    useEnvCreds();
    mockKeap([
      route('GET', '/crm/rest/v2/contacts/1', () =>
        new Response(`forbidden key=${process.env.KEAP_API_KEY}`, { status: 403 })
      ),
    ]);
    const res = await buildToolset(parseToolTiers('read')).dispatch('keap_get_contact', { contact_id: '1' });
    expect(res.isError).toBe(true);
    expect(textOf(res)).not.toContain(process.env.KEAP_API_KEY!);
    expect(textOf(res)).toMatch(/REDACTED|403/);
  });
});
