import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { scaffoldTheme, validateThemeFile } from '../src/themes/scaffold.js';
import { THEMES } from '../src/themes/index.js';

function withTempFile(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-theme-'));
  const file = path.join(dir, 'theme.json');
  return Promise.resolve(fn(file)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

describe('scaffoldTheme', () => {
  test('writes every color/font/size/spacing key from the extended theme', () => withTempFile((file) => {
    scaffoldTheme(file, 'dark');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(doc.extends, 'dark');
    assert.deepEqual(Object.keys(doc.colors).sort(), Object.keys(THEMES.dark.colors).sort());
    assert.deepEqual(doc.fonts, THEMES.dark.fonts);
    assert.equal(doc.spacing.lineHeight, THEMES.dark.spacing.lineHeight);
  }));

  test('defaults to extending "minimal"', () => withTempFile((file) => {
    scaffoldTheme(file);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(doc.extends, 'minimal');
  }));

  test('throws for an unknown base theme', () => withTempFile((file) => {
    assert.throws(() => scaffoldTheme(file, 'nonexistent'), /Unknown theme/);
  }));

  test('the scaffolded file itself validates cleanly', () => withTempFile((file) => {
    scaffoldTheme(file, 'professional');
    assert.deepEqual(validateThemeFile(file), []);
  }));
});

describe('validateThemeFile', () => {
  function writeDoc(file, doc) {
    fs.writeFileSync(file, JSON.stringify(doc), 'utf8');
  }

  test('flags an unknown top-level key', () => withTempFile((file) => {
    writeDoc(file, { bogus: true });
    const problems = validateThemeFile(file);
    assert.ok(problems.some((p) => p.includes('bogus')));
  }));

  test('flags a misspelled color key instead of silently ignoring it', () => withTempFile((file) => {
    writeDoc(file, { colors: { codeBackgorund: '112233' } });
    const problems = validateThemeFile(file);
    assert.ok(problems.some((p) => p.includes('colors.codeBackgorund')));
  }));

  test('flags an "extends" that is not a real built-in theme', () => withTempFile((file) => {
    writeDoc(file, { extends: 'nope' });
    const problems = validateThemeFile(file);
    assert.ok(problems.some((p) => p.includes('extends')));
  }));

  test('flags a color value that is not 6-digit hex', () => withTempFile((file) => {
    writeDoc(file, { colors: { accent: 'blue' } });
    const problems = validateThemeFile(file);
    assert.ok(problems.some((p) => p.includes('accent') && p.includes('hex')));
  }));

  test('a minimal, well-formed file has no problems', () => withTempFile((file) => {
    writeDoc(file, { extends: 'modern', colors: { accent: '2563EB' }, spacing: { lineHeight: 1.2 } });
    assert.deepEqual(validateThemeFile(file), []);
  }));
});
