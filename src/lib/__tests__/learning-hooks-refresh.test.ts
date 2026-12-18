import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';

vi.mock('child_process', () => ({
  execSync: vi.fn(),
  spawnSync: vi.fn(() => ({ status: 1, error: new Error('no csc in tests') })),
}));

const mockedExecSync = vi.mocked(execSync);

const VBS_OBSERVE =
  'wscript //nologo "C:/x/@rely-ai/caliber/dist/hook-runner.vbs" ' +
  '"C:/Program Files/nodejs/node.exe" "C:/x/@rely-ai/caliber/dist/bin.js" learn observe';
const VBS_FINALIZE =
  'wscript //nologo "C:/x/@rely-ai/caliber/dist/hook-runner.vbs" ' +
  '"C:/Program Files/nodejs/node.exe" "C:/x/@rely-ai/caliber/dist/bin.js" learn finalize --auto';

/**
 * Hook commands are stored relative to the project root (`.claude/settings.json`),
 * so these tests need a real cwd rather than a mocked fs.
 */
const ORIGINAL_PLATFORM = process.platform;
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

/**
 * The refresh is a Windows repair: there the invoker form changed (wscript/VBS
 * -> hook-launcher.exe) and ``hasStaleCaliberPath`` never fires. On POSIX the
 * stale-path repair owns it, so these run as win32 (csc is mocked away, so the
 * expected form is the unwrapped path).
 */
describe('learning-hook refresh (an installed hook is not necessarily a current one)', () => {
  let cwd: string;
  let tmp: string;

  beforeEach(async () => {
    setPlatform('win32');
    cwd = process.cwd();
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'caliber-hook-refresh-'));
    process.chdir(tmp);
    fs.mkdirSync('.claude');
    mockedExecSync.mockReturnValue('/usr/local/bin/caliber\n' as never);
    const { resetResolvedCaliber } = await import('../resolve-caliber.js');
    resetResolvedCaliber();
  });

  afterEach(() => {
    setPlatform(ORIGINAL_PLATFORM);
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.resetModules();
  });

  function writeSettings(obj: unknown): void {
    fs.writeFileSync(path.join('.claude', 'settings.json'), JSON.stringify(obj, null, 2));
  }

  function readSettings(): {
    hooks: Record<string, Array<{ hooks: Array<{ command: string; description?: string }> }>>;
  } {
    return JSON.parse(fs.readFileSync(path.join('.claude', 'settings.json'), 'utf-8'));
  }

  it('rewrites a stale caliber command an older version installed', async () => {
    // The wscript form is what a pre-fix install wrote. It is still a caliber
    // command, so `areLearningHooksInstalled()` says yes and installation is
    // skipped — which is why nothing but an explicit refresh can repair it.
    writeSettings({
      hooks: {
        PostToolUse: [{ matcher: '', hooks: [{ type: 'command', command: VBS_OBSERVE }] }],
        SessionEnd: [{ matcher: '', hooks: [{ type: 'command', command: VBS_FINALIZE }] }],
      },
    });

    const { installLearningHooks } = await import('../learning-hooks.js');
    const r = installLearningHooks();

    expect(r.alreadyInstalled).toBe(false); // two of four events were missing
    expect(r.refreshed).toBe(2);

    const after = readSettings();
    expect(after.hooks.PostToolUse[0].hooks[0].command).toBe(
      '/usr/local/bin/caliber learn observe',
    );
    expect(after.hooks.SessionEnd[0].hooks[0].command).toBe(
      '/usr/local/bin/caliber learn finalize --auto',
    );
    expect(JSON.stringify(after)).not.toContain('wscript');
  });

  it('refreshes a fully-installed project that install() would otherwise skip', async () => {
    writeSettings({
      hooks: {
        PostToolUse: [{ matcher: '', hooks: [{ type: 'command', command: VBS_OBSERVE }] }],
        PostToolUseFailure: [
          {
            matcher: '',
            hooks: [
              { type: 'command', command: VBS_OBSERVE.replace('observe', 'observe --failure') },
            ],
          },
        ],
        UserPromptSubmit: [
          {
            matcher: '',
            hooks: [
              { type: 'command', command: VBS_OBSERVE.replace('observe', 'observe --prompt') },
            ],
          },
        ],
        SessionEnd: [{ matcher: '', hooks: [{ type: 'command', command: VBS_FINALIZE }] }],
      },
    });

    const { installLearningHooks, areLearningHooksInstalled } =
      await import('../learning-hooks.js');
    expect(areLearningHooksInstalled()).toBe(true);

    const r = installLearningHooks();
    expect(r).toEqual({ installed: false, alreadyInstalled: true, refreshed: 4 });
    expect(JSON.stringify(readSettings())).not.toContain('wscript');
  });

  it('is idempotent — a current project is rewritten zero times', async () => {
    const { installLearningHooks, refreshLearningHooks } = await import('../learning-hooks.js');
    installLearningHooks();
    const before = fs.readFileSync(path.join('.claude', 'settings.json'), 'utf-8');

    expect(refreshLearningHooks().updated).toBe(0);
    expect(fs.readFileSync(path.join('.claude', 'settings.json'), 'utf-8')).toBe(before);
  });

  it('leaves hooks that are not caliber alone', async () => {
    writeSettings({
      hooks: {
        PostToolUse: [
          { matcher: '', hooks: [{ type: 'command', command: VBS_OBSERVE }] },
          { matcher: '', hooks: [{ type: 'command', command: 'my-own-linter --fix' }] },
        ],
      },
    });

    const { refreshLearningHooks } = await import('../learning-hooks.js');
    expect(refreshLearningHooks().updated).toBe(1);

    const after = readSettings();
    expect(after.hooks.PostToolUse[1].hooks[0].command).toBe('my-own-linter --fix');
  });

  it('preserves the entry the user may have re-described', async () => {
    writeSettings({
      hooks: {
        PostToolUse: [
          {
            matcher: 'Edit',
            hooks: [{ type: 'command', command: VBS_OBSERVE, description: 'mine, do not touch' }],
          },
        ],
      },
    });

    const { refreshLearningHooks } = await import('../learning-hooks.js');
    refreshLearningHooks();

    const entry = readSettings().hooks.PostToolUse[0] as unknown as {
      matcher: string;
      hooks: Array<{ command: string; description?: string }>;
    };
    expect(entry.matcher).toBe('Edit');
    expect(entry.hooks[0].description).toBe('mine, do not touch');
    expect(entry.hooks[0].command).toBe('/usr/local/bin/caliber learn observe');
  });

  it('refresh-only never enables a hook the project did not have', async () => {
    // An upgrade repairs what is installed. Deciding a project should now run
    // the refresh hook is the user's call, and `--refresh` must not make it.
    writeSettings({ hooks: {} });

    const { refreshHook } = await import('../hooks.js');
    const { refreshLearningHooks } = await import('../learning-hooks.js');
    expect(refreshHook().updated).toBe(0);
    expect(refreshLearningHooks().updated).toBe(0);

    expect(readSettings()).toEqual({ hooks: {} });
  });

  it('upgrades the SessionEnd refresh hook too', async () => {
    // Same hole in the other installer: findHookIndex() matches on identity,
    // so a stale refresh command reported "already enabled" forever.
    writeSettings({
      hooks: {
        SessionEnd: [
          {
            matcher: '',
            hooks: [
              {
                type: 'command',
                command:
                  'wscript //nologo "C:/x/@rely-ai/caliber/dist/hook-runner.vbs" ' +
                  '"C:/Program Files/nodejs/node.exe" ' +
                  '"C:/x/@rely-ai/caliber/dist/bin.js" refresh --quiet',
              },
            ],
          },
        ],
      },
    });

    const { installHook } = await import('../hooks.js');
    const r = installHook();
    expect(r).toEqual({ installed: true, alreadyInstalled: false, upgraded: true });
    expect(readSettings().hooks.SessionEnd[0].hooks[0].command).toBe(
      '/usr/local/bin/caliber refresh --quiet',
    );

    // Second run has nothing to do.
    expect(installHook().upgraded).toBe(false);
  });
  it("on POSIX keeps a teammate's live caliber path (the stale-path repair decides)", async () => {
    setPlatform('linux');
    const home = process.env.HOME;
    process.env.HOME = tmp; // resolving may write the $HOME launcher
    try {
      const bin = path.join(tmp, 'teammate', 'bin');
      fs.mkdirSync(bin, { recursive: true });
      fs.writeFileSync(path.join(bin, 'caliber'), '#!/bin/sh\n', { mode: 0o755 });
      const live = `${path.join(bin, 'caliber')} learn observe`;
      writeSettings({
        hooks: { PostToolUse: [{ matcher: '', hooks: [{ type: 'command', command: live }] }] },
      });

      const { refreshLearningHooks } = await import('../learning-hooks.js');
      expect(refreshLearningHooks()).toEqual({ updated: 0 });
      expect(readSettings().hooks.PostToolUse[0].hooks[0].command).toBe(live);
    } finally {
      process.env.HOME = home;
    }
  });
  it("on Windows keeps another host's command in a shared hooks file", async () => {
    // .claude/settings.json and .cursor/hooks.json are committed; a POSIX host's
    // command must survive a Windows refresh, or the two hosts rewrite each
    // other's files forever (seen on pandorum, 2026-12-18).
    const foreign = [
      '/opt/homebrew/bin/caliber learn observe', // differs from this host's resolved path
      '"$HOME"/.caliber/bin/caliber learn observe',
      'caliber learn observe',
      'npx --yes @rely-ai/caliber learn observe',
    ];
    writeSettings({
      hooks: {
        PostToolUse: foreign.map((command) => ({
          matcher: '',
          hooks: [{ type: 'command', command }],
        })),
      },
    });
    fs.mkdirSync('.cursor');
    const cursor = { version: 1, hooks: { postToolUse: [{ command: foreign[0] }] } };
    fs.writeFileSync(path.join('.cursor', 'hooks.json'), JSON.stringify(cursor, null, 2));

    const { refreshLearningHooks, refreshCursorLearningHooks } =
      await import('../learning-hooks.js');
    expect(refreshLearningHooks()).toEqual({ updated: 0 });
    expect(refreshCursorLearningHooks()).toEqual({ updated: 0 });
    expect(readSettings().hooks.PostToolUse.map((e) => e.hooks[0].command)).toEqual(foreign);
    expect(JSON.parse(fs.readFileSync(path.join('.cursor', 'hooks.json'), 'utf-8'))).toEqual(
      cursor,
    );
  });

  it('on Windows still rewrites an older Windows invoker', async () => {
    const old = '"C:/x/node.exe" "C:/x/@rely-ai/caliber/dist/bin.js" learn observe';
    writeSettings({
      hooks: { PostToolUse: [{ matcher: '', hooks: [{ type: 'command', command: old }] }] },
    });
    const { refreshLearningHooks } = await import('../learning-hooks.js');
    expect(refreshLearningHooks()).toEqual({ updated: 1 });
    expect(readSettings().hooks.PostToolUse[0].hooks[0].command).not.toBe(old);
  });
});
