import { readFileSync } from 'node:fs';
import { logger } from './utils/logger.js';

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown };
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch (err) {
    logger.warn('Could not read package.json version; reporting 0.0.0', { error: (err as Error).name });
    return '0.0.0';
  }
}

export const VERSION = readVersion();
