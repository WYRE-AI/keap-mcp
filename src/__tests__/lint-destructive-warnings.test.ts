import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../scripts/lint-destructive-warnings.mjs', import.meta.url));

function lint(source: string) {
  const dir = mkdtempSync(join(tmpdir(), 'lint-destructive-'));
  try {
    writeFileSync(join(dir, 'tools.ts'), source);
    return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('lint-destructive-warnings', () => {
  it('flags an unwarned destructive tool even when the next tool is warned', () => {
    const res = lint(`
export const TOOLS = [
  { tool: { name: 'keap_delete_widget', description: 'Delete a widget.', annotations: WRITE } },
  {
    tool: {
      name: 'keap_delete_gadget',
      description: '⚠ DESTRUCTIVE: Delete a gadget.',
      annotations: { destructiveHint: true },
    },
  },
];
`);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('keap_delete_widget');
    expect(res.stderr).not.toContain('keap_delete_gadget');
    expect(res.stderr).toContain('1 destructive tool(s) missing warnings');
  });

  it('requires the warning as the description prefix', () => {
    const res = lint(`
export const TOOLS = [
  { tool: { name: 'keap_delete_widget', description: 'Delete. ⚠ DESTRUCTIVE', annotations: ADMIN } },
];
`);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('description prefix');
  });
});
