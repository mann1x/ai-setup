import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { removeDisabledModelBlocks } from '../refresh.js';
import { appendModelBlock } from '../pre-commit-block.js';

describe('removeDisabledModelBlocks', () => {
  let root: string;
  const withBlock = (body: string) => appendModelBlock(body, true) + '\n## After\n';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'caliber-model-block-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('opted out: strips the block from managed docs at the root and in config dirs', () => {
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), withBlock('# Root'));
    fs.writeFileSync(path.join(root, 'AGENTS.md'), withBlock('# Agents'));
    fs.mkdirSync(path.join(root, 'pkg', '.github'), { recursive: true });
    fs.writeFileSync(path.join(root, 'pkg', '.github', 'copilot-instructions.md'), withBlock('# Pkg'));
    fs.writeFileSync(path.join(root, 'README.md'), withBlock('# Not a managed doc'));

    const changed = removeDisabledModelBlocks(root, ['.', 'pkg'], false);

    expect(changed.sort()).toEqual(['AGENTS.md', 'CLAUDE.md', 'pkg/.github/copilot-instructions.md']);
    for (const f of changed) {
      const c = fs.readFileSync(path.join(root, f), 'utf-8');
      expect(c).not.toContain('caliber:managed:model-config');
      expect(c).toContain('## After');
    }
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf-8')).toContain('caliber:managed:model-config');
  });

  it('opted in, or nothing to strip: touches nothing', () => {
    const claude = path.join(root, 'CLAUDE.md');
    fs.writeFileSync(claude, withBlock('# Root'));
    expect(removeDisabledModelBlocks(root, ['.'], true)).toEqual([]);
    expect(fs.readFileSync(claude, 'utf-8')).toContain('caliber:managed:model-config');

    const own = '# X\n\n## Model Configuration\n\nWe pin opus via CALIBER_MODEL.\n';
    fs.writeFileSync(claude, own);
    expect(removeDisabledModelBlocks(root, ['.'], false)).toEqual([]);
    expect(fs.readFileSync(claude, 'utf-8')).toBe(own);
  });
});
