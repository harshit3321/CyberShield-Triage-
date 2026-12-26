import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadProjectEnv } from '../src/env.js';

test('loads dotenv values, preserves exported values, and allows a missing file', () => {
  const folder = mkdtempSync(join(tmpdir(), 'cybershield-env-'));
  const path = join(folder, '.env');
  const loadedKey = 'CYBERSHIELD_TEST_DOTENV_LOAD';
  const exportedKey = 'CYBERSHIELD_TEST_DOTENV_PRECEDENCE';
  const previousLoaded = process.env[loadedKey];
  const previousExported = process.env[exportedKey];

  try {
    assert.doesNotThrow(() => loadProjectEnv(path));
    writeFileSync(path, loadedKey + '=from-file\n' + exportedKey + '=from-file\n');
    delete process.env[loadedKey];
    process.env[exportedKey] = 'from-process';
    loadProjectEnv(path);
    assert.equal(process.env[loadedKey], 'from-file');
    assert.equal(process.env[exportedKey], 'from-process');
  } finally {
    delete process.env[loadedKey];
    delete process.env[exportedKey];
    if (previousLoaded !== undefined) process.env[loadedKey] = previousLoaded;
    if (previousExported !== undefined) process.env[exportedKey] = previousExported;
    rmSync(path, { force: true });
    rmdirSync(folder);
  }
});
