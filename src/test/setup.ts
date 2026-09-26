import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, vi } from 'vitest';

// Because hooks write under os.homedir(), tests must never see the real home.
const isolatedHome = path.join(os.tmpdir(), `caliber-test-home-${randomUUID()}`);
process.env.HOME = isolatedHome;
process.env.USERPROFILE = isolatedHome;
// Because fully skipped files run neither hook, they leave no directory behind.
beforeAll(() => fs.mkdirSync(isolatedHome, { recursive: true }));
afterAll(() => fs.rmSync(isolatedHome, { recursive: true, force: true }));

// Pin the managed model block on: modelBlockEnabled() otherwise reads the
// developer's real ~/.caliber/config.json, so a machine with
// "modelBlock": false would fail every test that expects the block.
process.env.CALIBER_MODEL_BLOCK = '1';

vi.mock('../llm/index.js', () => ({
  loadConfig: vi.fn().mockReturnValue({ provider: 'anthropic', model: 'claude-sonnet-4-6', apiKey: 'test-key' }),
  getProvider: vi.fn().mockReturnValue({
    call: vi.fn().mockResolvedValue('{}'),
    stream: vi.fn(),
  }),
  llmCall: vi.fn().mockResolvedValue('{}'),
  llmJsonCall: vi.fn().mockResolvedValue({}),
}));
