import chalk from 'chalk';
import fs from 'fs';
import {
  isHookInstalled,
  installHook,
  removeHook,
  isPreCommitHookInstalled,
  installPreCommitHook,
  removePreCommitHook,
  isNotificationHookInstalled,
  installNotificationHook,
  removeNotificationHook,
  isSessionStartHookInstalled,
  installSessionStartHook,
  removeSessionStartHook,
  isSessionStartSyncHookInstalled,
  installSessionStartSyncHook,
  removeSessionStartSyncHook,
  isPostToolUseSyncHookInstalled,
  installPostToolUseSyncHook,
  removePostToolUseSyncHook,
  refreshHook,
} from '../lib/hooks.js';
import {
  installLearningHooks,
  installCursorLearningHooks,
  refreshLearningHooks,
  refreshCursorLearningHooks,
} from '../lib/learning-hooks.js';

interface HookDef {
  id: string;
  label: string;
  description: string;
  isInstalled: () => boolean;
  install: () => { installed: boolean; alreadyInstalled: boolean; upgraded?: boolean };
  remove: () => { removed: boolean; notFound: boolean };
}

const HOOKS: HookDef[] = [
  {
    id: 'session-end',
    label: 'Claude Code SessionEnd',
    description: 'Auto-refresh CLAUDE.md when a Claude Code session ends',
    isInstalled: isHookInstalled,
    install: installHook,
    remove: removeHook,
  },
  {
    id: 'pre-commit',
    label: 'Git pre-commit',
    description: 'Auto-refresh CLAUDE.md before each git commit',
    isInstalled: isPreCommitHookInstalled,
    install: installPreCommitHook,
    remove: removePreCommitHook,
  },
  {
    id: 'session-start',
    label: 'Claude Code SessionStart',
    description: 'Check config freshness when a session starts',
    isInstalled: isSessionStartHookInstalled,
    install: installSessionStartHook,
    remove: removeSessionStartHook,
  },
  {
    id: 'sync-session-start',
    label: 'Agent sync (SessionStart)',
    description: 'Mirror skills, rules and plugins across every agent when a session starts',
    isInstalled: isSessionStartSyncHookInstalled,
    install: installSessionStartSyncHook,
    remove: removeSessionStartSyncHook,
  },
  {
    id: 'sync-on-edit',
    label: 'Agent sync (on edit)',
    description: 'Mirror a skill or rule edit to the other agents mid-session',
    isInstalled: isPostToolUseSyncHookInstalled,
    install: installPostToolUseSyncHook,
    remove: removePostToolUseSyncHook,
  },
  {
    id: 'notification',
    label: 'Claude Code Notification',
    description: 'Warn when agent configs are stale (>15 commits behind)',
    isInstalled: isNotificationHookInstalled,
    install: installNotificationHook,
    remove: removeNotificationHook,
  },
];

function printStatus() {
  console.log(chalk.bold('\n  Hooks\n'));
  for (const hook of HOOKS) {
    const installed = hook.isInstalled();
    const icon = installed ? chalk.green('✓') : chalk.dim('✗');
    const state = installed ? chalk.green('enabled') : chalk.dim('disabled');
    console.log(`  ${icon} ${hook.label.padEnd(26)} ${state}`);
    console.log(chalk.dim(`    ${hook.description}`));
  }
  console.log('');
}

// --- Interactive mode (default when running `caliber hooks`) ---

export async function hooksCommand(options: {
  install?: boolean;
  remove?: boolean;
  refresh?: boolean;
}) {
  if (!options.install && !options.remove && !options.refresh) {
    console.log(
      chalk.dim('\n  Note: caliber now adds refresh instructions directly to config files.'),
    );
    console.log(
      chalk.dim('  These hooks are available for non-agent workflows (manual commits).\n'),
    );
  }

  if (options.refresh) {
    // Repair only. Rewrites caliber-owned hook commands that an older version
    // wrote and leaves every enable/disable decision exactly as it is.
    let total = 0;
    total += refreshHook().updated;
    if (fs.existsSync('.claude')) total += refreshLearningHooks().updated;
    if (fs.existsSync('.cursor')) total += refreshCursorLearningHooks().updated;
    if (total === 0) {
      console.log(chalk.dim('  All caliber hook commands are already current.'));
    } else {
      console.log(
        chalk.green('  ✓') + ` ${total} hook command(s) rewritten for this caliber version`,
      );
    }
    return;
  }

  if (options.install) {
    for (const hook of HOOKS) {
      const result = hook.install();
      if (result.upgraded) {
        console.log(chalk.green('  ✓') + ` ${hook.label} upgraded to latest version`);
      } else if (result.alreadyInstalled) {
        console.log(chalk.dim(`  ${hook.label} already enabled.`));
      } else {
        console.log(chalk.green('  ✓') + ` ${hook.label} enabled`);
      }
    }
    // Also install learning hooks alongside refresh hooks
    if (fs.existsSync('.claude')) {
      const r = installLearningHooks();
      if (r.installed) console.log(chalk.green('  ✓') + ' Claude Code learning hooks enabled');
      if ((r.refreshed ?? 0) > 0) {
        console.log(
          chalk.green('  ✓') +
            ` Claude Code learning hooks: ${r.refreshed} command(s) rewritten for this version`,
        );
      }
    }
    if (fs.existsSync('.cursor')) {
      const r = installCursorLearningHooks();
      if (r.installed) console.log(chalk.green('  ✓') + ' Cursor learning hooks enabled');
      if ((r.refreshed ?? 0) > 0) {
        console.log(
          chalk.green('  ✓') +
            ` Cursor learning hooks: ${r.refreshed} command(s) rewritten for this version`,
        );
      }
    }
    return;
  }

  if (options.remove) {
    for (const hook of HOOKS) {
      const result = hook.remove();
      if (result.notFound) {
        console.log(chalk.dim(`  ${hook.label} already disabled.`));
      } else {
        console.log(chalk.green('  ✓') + ` ${hook.label} removed`);
      }
    }
    return;
  }

  // Interactive toggle UI
  if (!process.stdin.isTTY) {
    printStatus();
    return;
  }

  const { stdin, stdout } = process;
  let cursor = 0;
  let lineCount = 0;

  // Snapshot current state into a mutable array
  const states = HOOKS.map((h) => h.isInstalled());

  function render(): string {
    const lines: string[] = [];
    lines.push(chalk.bold('  Hooks'));
    lines.push('');

    for (let i = 0; i < HOOKS.length; i++) {
      const hook = HOOKS[i];
      const enabled = states[i];
      const toggle = enabled ? chalk.green('[on] ') : chalk.dim('[off]');
      const ptr = i === cursor ? chalk.cyan('>') : ' ';
      lines.push(`  ${ptr} ${toggle} ${hook.label}`);
      lines.push(chalk.dim(`        ${hook.description}`));
    }

    lines.push('');
    lines.push(chalk.dim('  ↑↓ navigate  ⎵ toggle  a all on  n all off  ⏎ apply  q cancel'));
    return lines.join('\n');
  }

  function draw(initial: boolean) {
    if (!initial && lineCount > 0) {
      stdout.write(`\x1b[${lineCount}A`);
    }
    stdout.write('\x1b[0J');
    const output = render();
    stdout.write(output + '\n');
    lineCount = output.split('\n').length;
  }

  return new Promise<void>((resolve) => {
    console.log('');
    draw(true);

    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    function cleanup() {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    }

    function apply() {
      let changed = 0;
      for (let i = 0; i < HOOKS.length; i++) {
        const hook = HOOKS[i];
        const wasInstalled = hook.isInstalled();
        const wantEnabled = states[i];

        if (wantEnabled && !wasInstalled) {
          hook.install();
          console.log(chalk.green('  ✓') + ` ${hook.label} enabled`);
          changed++;
        } else if (!wantEnabled && wasInstalled) {
          hook.remove();
          console.log(chalk.green('  ✓') + ` ${hook.label} disabled`);
          changed++;
        }
      }
      if (changed === 0) {
        console.log(chalk.dim('  No changes.'));
      }
      console.log('');
    }

    function onData(key: string) {
      switch (key) {
        case '\x1b[A':
          cursor = (cursor - 1 + HOOKS.length) % HOOKS.length;
          draw(false);
          break;
        case '\x1b[B':
          cursor = (cursor + 1) % HOOKS.length;
          draw(false);
          break;
        case ' ':
          states[cursor] = !states[cursor];
          draw(false);
          break;
        case 'a':
          states.fill(true);
          draw(false);
          break;
        case 'n':
          states.fill(false);
          draw(false);
          break;
        case '\r':
        case '\n':
          cleanup();
          apply();
          resolve();
          break;
        case 'q':
        case '\x1b':
        case '\x03':
          cleanup();
          console.log(chalk.dim('\n  Cancelled.\n'));
          resolve();
          break;
      }
    }

    stdin.on('data', onData);
  });
}
