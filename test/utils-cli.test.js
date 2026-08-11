import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveOnPath, findExecutable, quoteShellArg } from '../src/utils/cli.js';

describe('resolveOnPath', () => {
  test('resolves a real command to an absolute path', () => {
    const found = resolveOnPath('node');
    assert.ok(found);
    assert.ok(path.isAbsolute(found));
  });

  test('returns null for a command that does not exist', () => {
    assert.equal(resolveOnPath('slidecraft-definitely-not-a-real-command-xyz'), null);
  });
});

describe('quoteShellArg', () => {
  test('leaves a plain path/word unquoted', () => {
    assert.equal(quoteShellArg('/usr/bin/foo-1.2'), '/usr/bin/foo-1.2');
  });

  test('quotes and escapes an argument containing spaces/quotes', () => {
    assert.equal(quoteShellArg('a "weird" arg'), '"a \\"weird\\" arg"');
  });
});

describe('findExecutable', () => {
  test('an env var pointing at an existing file wins first', () => {
    process.env.SLIDECRAFT_TEST_BIN = process.execPath;
    try {
      const found = findExecutable({ envVars: ['SLIDECRAFT_TEST_BIN'], commands: ['node'] });
      assert.equal(found, process.execPath);
    } finally {
      delete process.env.SLIDECRAFT_TEST_BIN;
    }
  });

  test('falls back to a known absolute path', () => {
    const found = findExecutable({ paths: [process.execPath] });
    assert.equal(found, process.execPath);
  });

  test('falls back to searching PATH via a command name', () => {
    const found = findExecutable({ commands: ['node'] });
    assert.ok(found);
    assert.ok(path.isAbsolute(found));
  });

  test('returns null when nothing matches', () => {
    const found = findExecutable({ commands: ['slidecraft-definitely-not-a-real-command-xyz'] });
    assert.equal(found, null);
  });

  // Regression test for the exact bug this file's PR description calls
  // out: a tool (like poppler's pdftoppm) that has no long-option parsing
  // and treats "--version" as an input filename, exiting nonzero — the
  // default probe flag must be overridable per tool, or that tool reads
  // as "not installed" even when it plainly is.
  describe('versionFlag override (a tool with no "--version" support)', () => {
    let dir;
    let originalPath;

    before(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-cli-test-'));
      const script = [
        '#!/bin/sh',
        'if [ "$1" = "-v" ]; then exit 0; fi',
        'exit 1',
      ].join('\n');
      fs.writeFileSync(path.join(dir, 'weirdtool'), script, { mode: 0o755 });
      originalPath = process.env.PATH;
      process.env.PATH = `${dir}${path.delimiter}${originalPath}`;
    });

    after(() => {
      process.env.PATH = originalPath;
      fs.rmSync(dir, { recursive: true, force: true });
    });

    test('the default "--version" probe reports it as unavailable', () => {
      assert.equal(findExecutable({ commands: ['weirdtool'] }), null);
    });

    test('overriding versionFlag to "-v" finds it', () => {
      const found = findExecutable({ commands: ['weirdtool'], versionFlag: '-v' });
      assert.ok(found);
      assert.match(found, /weirdtool$/);
    });
  });
});
