import { afterEach } from 'vitest';
import { resetGatewayLock } from '../config.js';
import { resetToolsets } from '../tools/index.js';

afterEach(() => {
  resetGatewayLock();
  resetToolsets();
  for (const key of [
    'KEAP_API_KEY',
    'KEAP_BASE_URL',
    'KEAP_TOOL_TIERS',
    'KEAP_ALLOW_BASE_URL_OVERRIDE',
    'AUTH_MODE',
    'CONDUIT_S2S_SECRET',
    'MCP_ALLOW_INSECURE_DEV',
    'MCP_HTTP_HOST',
    'MCP_HTTP_PORT',
    'MCP_ALLOWED_HOSTS',
  ]) {
    delete process.env[key];
  }
});
