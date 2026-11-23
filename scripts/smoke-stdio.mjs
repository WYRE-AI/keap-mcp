#!/usr/bin/env node
// Spawns the built stdio server (dist/index.js) against a local mock Keap API
// and checks tools/list, tier defaults, and one real tool round-trip.
// Usage: npm run build && npm run smoke:stdio
import { createServer } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const MOCK_API_KEY = 'smoke-keap-api-key-not-real-41c2';

const keap = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Content-Type', 'application/json');
  if (req.headers['x-keap-api-key'] !== MOCK_API_KEY) {
    res.statusCode = 401;
    res.end('{"error":"unauthorized"}');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/crm/rest/v2/contacts') {
    res.end(JSON.stringify({ contacts: [{ id: '1', given_name: 'Ada' }] }));
  } else {
    res.statusCode = 404;
    res.end('{}');
  }
});
await new Promise((resolve) => keap.listen(0, '127.0.0.1', resolve));
const { port } = keap.address();

function fail(message) {
  console.error(`smoke-stdio: FAIL - ${message}`);
  process.exitCode = 1;
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['dist/index.js'],
  env: {
    PATH: process.env.PATH ?? '',
    LOG_LEVEL: 'error',
    KEAP_API_KEY: MOCK_API_KEY,
    KEAP_BASE_URL: `http://127.0.0.1:${port}`,
    KEAP_ALLOW_BASE_URL_OVERRIDE: '1',
    KEAP_TOOL_TIERS: 'read,write',
  },
});
const client = new Client({ name: 'smoke', version: '0.0.0' });

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  if (tools.length !== 20) fail(`expected 20 default tools, got ${tools.length}`);
  if (names.some((n) => /delete_contact|create_tag|update_user|delete_tag|apply_tags|remove_tags/.test(n))) {
    fail('admin tools are exposed by default');
  }
  if (!names.includes('keap_list_contacts')) fail('keap_list_contacts missing');

  const result = await client.callTool({ name: 'keap_list_contacts', arguments: { page_size: 10 } });
  const text = result.content?.[0]?.text ?? '';
  if (result.isError || !text.includes('Ada')) fail(`tool call did not round-trip: ${text.slice(0, 200)}`);
  if (text.includes(MOCK_API_KEY)) fail('API key leaked into output');

  const unknown = await client.callTool({ name: 'keap_delete_contact', arguments: { contact_id: '1', confirm: true } });
  if (!unknown.isError) fail('admin tool callable without KEAP_TOOL_TIERS=admin');

  if (!process.exitCode) console.log(`smoke-stdio: OK (${tools.length} tools, round-trip via mock Keap on :${port})`);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
} finally {
  await client.close().catch(() => {});
  keap.close();
}
