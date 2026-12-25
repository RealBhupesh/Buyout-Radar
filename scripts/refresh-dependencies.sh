#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "${BASH_SOURCE[0]}")/.."
export npm_config_cache="${npm_config_cache:-$HOME/.npm}"
mkdir -p "$npm_config_cache"
exec 9>"$npm_config_cache/buyout-install.lock"
flock 9

# Reuse a complete snapshot. Refresh only the affected dependency tree.
node --input-type=module - "$(command -v npm)" "$@" <<'NODE'
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { accessSync, existsSync, globSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const force = process.argv[3] === '--force';
if (process.argv.length > 4 || (process.argv.length === 4 && !force)) {
  throw new Error('Usage: bash scripts/refresh-dependencies.sh [--force]');
}

const npm = realpathSync(process.argv[2]);
const npmVersion = JSON.parse(readFileSync(join(dirname(npm), '../package.json'), 'utf8')).version;
const flags = ['ci', '--include=dev', '--prefer-offline', '--no-audit', '--no-fund'];

function install(directory, manifests, args, entryPoints) {
  const modules = join(directory, 'node_modules');
  const marker = join(modules, '.buyout-install');
  const installed = join(modules, '.package-lock.json');
  const inputs = createHash('sha256');
  inputs.update(JSON.stringify([process.version, process.platform, process.arch, npmVersion, flags, args]));
  for (const path of manifests.sort()) {
    inputs.update(path).update(readFileSync(join(directory, path)));
  }

  function fingerprint() {
    const lock = readFileSync(installed, 'utf8');
    const state = inputs.copy().update(lock);
    for (const path of Object.keys(JSON.parse(lock).packages)) {
      state.update(readFileSync(join(directory, path, 'package.json')));
    }
    for (const path of entryPoints) accessSync(join(modules, path));
    return state.digest('hex');
  }

  if (!force && existsSync(marker)) {
    try {
      if (readFileSync(marker, 'utf8') === fingerprint()) {
        console.log('Reusing locked dependencies in', directory);
        return;
      }
    } catch {
      console.log('Repairing incomplete dependencies in', directory);
    }
  }
  // Do not trust a previous stamp if npm exits before rebuilding the tree.
  rmSync(marker, { force: true });
  execFileSync(npm, [...flags, ...args], { cwd: directory, stdio: 'inherit' });
  writeFileSync(marker, fingerprint());
}

const workspaces = globSync(['apps/*/package.json', 'packages/*/package.json']);
install('.', ['package.json', 'package-lock.json', ...workspaces], [], [
  '.bin/next', '.bin/tsc', '.bin/tsx', '.bin/vitest', '.bin/playwright'
]);
install('tools/mcp', ['package.json', 'package-lock.json'], ['--ignore-scripts'], [
  '@modelcontextprotocol/server/dist/index.mjs', '@modelcontextprotocol/client/dist/index.mjs'
]);
NODE
