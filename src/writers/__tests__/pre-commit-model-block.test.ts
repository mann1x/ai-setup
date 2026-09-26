import { describe, it, expect } from 'vitest';
import { appendModelBlock, hasModelBlock, removeModelBlock } from '../pre-commit-block.js';
import { DEFAULT_MODELS } from '../../llm/config.js';

describe('appendModelBlock / hasModelBlock', () => {
  it('hasModelBlock is true when managed marker present', () => {
    expect(hasModelBlock('x\n<!-- caliber:managed:model-config -->\n')).toBe(true);
  });

  it('hasModelBlock is false without marker', () => {
    expect(hasModelBlock('# Only docs')).toBe(false);
  });

  it('appendModelBlock adds block with default model from config', () => {
    const out = appendModelBlock('# Hello');
    expect(out).toContain('<!-- caliber:managed:model-config -->');
    expect(out).toContain(DEFAULT_MODELS.anthropic);
    expect(out).toContain('## Model Configuration');
    expect(out).toContain('high effort');
    expect(out).toContain('CALIBER_MODEL');
  });

  it('appendModelBlock is idempotent when marker exists', () => {
    const once = appendModelBlock('# A');
    expect(appendModelBlock(once)).toBe(once);
  });

  it('opted out: adds nothing', () => {
    expect(appendModelBlock('# Hello\n', false)).toBe('# Hello\n');
  });

  it('opted out: takes back a block written earlier, keeping what follows it', () => {
    const withBlock = appendModelBlock('# Hello', true) + '\n## After\n\ntext\n';
    const out = appendModelBlock(withBlock, false);
    expect(out).not.toContain('caliber:managed:model-config');
    expect(out).not.toContain(DEFAULT_MODELS.anthropic);
    expect(out).toBe('# Hello\n\n## After\n\ntext\n');
  });

  it('leaves a hand-written Model Configuration section alone', () => {
    const own = '# X\n\n## Model Configuration\n\nWe pin opus via CALIBER_MODEL.\n';
    expect(removeModelBlock(own)).toBe(own);
    expect(appendModelBlock(own, false)).toBe(own);
  });
});
