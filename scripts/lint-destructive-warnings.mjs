#!/usr/bin/env node
// Lint MCP tool definitions for missing destructive-action warnings.
// Usage: node scripts/lint-destructive-warnings.mjs [path ...]
// Exits 1 if any tool whose name matches a destructive verb lacks both
// (a) a "⚠ DESTRUCTIVE" or "⚠ HIGH-IMPACT" prefix in its description, AND
// (b) annotations.destructiveHint: true.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DESTRUCTIVE_VERBS = [
  'delete',
  'remove',
  'destroy',
  'wipe',
  'purge',
  'drop',
  'disable',
  'deactivate',
  'suspend',
  'revoke',
  'reset_password',
  'reset_mfa',
  'offboard',
  'terminate',
  'archive',
  'unarchive',
];

const SKIP_PATTERNS = [/_dropdown\b/, /_list\b/, /_search\b/, /_get\b/, /_remove_tags\b/];

const SKIP_DIRS = new Set(['node_modules', 'dist', '__tests__', '.git', 'docs']);

function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(entry)) continue;
      yield* walk(full);
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts') && !entry.endsWith('.test.ts')) {
      yield full;
    }
  }
}

const roots = process.argv.slice(2);
if (roots.length === 0) roots.push('.');

let violations = 0;

for (const root of roots) {
  for (const file of walk(resolve(root))) {
    const src = readFileSync(file, 'utf8');
    const matches = [...src.matchAll(/name:\s*['"]([a-zA-Z0-9_]+)['"]/g)];
    for (const [i, match] of matches.entries()) {
      const toolName = match[1];
      const lower = toolName.toLowerCase();

      if (SKIP_PATTERNS.some((p) => p.test(lower))) continue;
      if (!DESTRUCTIVE_VERBS.some((v) => lower.includes(v))) continue;

      // Bound both checks to this tool's definition so a neighbour cannot satisfy them.
      const window = src.slice(match.index, matches[i + 1]?.index ?? src.length);
      const description = /description:\s*(['"`])([\s\S]*?)\1/.exec(window)?.[2] ?? '';
      const hasWarningPrefix = /^\s*⚠\s*(DESTRUCTIVE|HIGH-IMPACT)/.test(description);
      // Accept an inline destructiveHint, or the shared ADMIN / WRITE_DESTRUCTIVE annotations.
      const hasDestructiveHint =
        /destructiveHint\s*:\s*true/.test(window) || /annotations:\s*(ADMIN|WRITE_DESTRUCTIVE)\b/.test(window);

      if (!hasWarningPrefix || !hasDestructiveHint) {
        violations++;
        const lineNum = src.slice(0, match.index).split('\n').length;
        const missing = [
          !hasWarningPrefix && 'description prefix (⚠ DESTRUCTIVE/HIGH-IMPACT)',
          !hasDestructiveHint && 'annotations.destructiveHint: true',
        ]
          .filter(Boolean)
          .join(' + ');
        console.error(`${file}:${lineNum}  ${toolName}  missing: ${missing}`);
      }
    }
  }
}

if (violations > 0) {
  console.error(`\n${violations} destructive tool(s) missing warnings.`);
  process.exit(1);
}
console.log('All destructive tools carry the required warnings.');
