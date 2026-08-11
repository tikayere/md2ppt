import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getTheme, hasTheme, listThemes, applyConfigOverrides, loadThemeFile } from '../src/themes/index.js';

describe('getTheme / hasTheme', () => {
  test('returns the named theme', () => {
    assert.equal(getTheme('dark').name, 'dark');
  });

  test('falls back to minimal for an unknown theme name', () => {
    assert.equal(getTheme('not-a-real-theme').name, 'minimal');
  });

  test('hasTheme distinguishes a real name from a typo', () => {
    assert.equal(hasTheme('professional'), true);
    assert.equal(hasTheme('professionl'), false);
  });

  test('listThemes returns all built-ins with display metadata', () => {
    const names = listThemes().map(t => t.name);
    assert.ok(names.includes('minimal'));
    assert.ok(names.includes('dark'));
    assert.equal(names.length, 5);
  });
});

describe('applyConfigOverrides', () => {
  test('overrides accent color and fonts without mutating the base theme', () => {
    const base = getTheme('minimal');
    const themed = applyConfigOverrides(base, { accentColor: '0D9488', fontTitle: 'Georgia' });
    assert.equal(themed.colors.accent, '0D9488');
    assert.equal(themed.fonts.title, 'Georgia');
    assert.equal(base.colors.accent, '2563EB'); // original untouched
  });

  test('slideNumbers=false is threaded onto the theme', () => {
    const base = getTheme('minimal');
    const themed = applyConfigOverrides(base, { slideNumbers: false });
    assert.equal(themed.slideNumbers, false);
  });
});

describe('loadThemeFile', () => {
  test('layers a custom JSON theme over its "extends" base', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-theme-'));
    const file = path.join(dir, 'brand.json');
    fs.writeFileSync(file, JSON.stringify({
      extends: 'professional',
      colors: { accent: '112233' },
      fonts: { title: 'Georgia' },
    }));

    const theme = loadThemeFile(file);
    assert.equal(theme.colors.accent, '112233');
    assert.equal(theme.fonts.title, 'Georgia');
    // Untouched values still inherited from the "professional" base
    assert.equal(theme.colors.body, getTheme('professional').colors.body);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  // Regression test: a user naturally writes colors the normal CSS way
  // ("#0D9488"), but every built-in theme (and downstream consumers like
  // buildMermaidOptions, which does `#${color}`) assumes bare 6-digit hex
  // with no "#". Without stripping it here, the color gets double-hashed
  // ("##0D9488") wherever it's later interpolated into a CSS string —
  // which mermaid's renderer rejects outright with "Unsupported color
  // format".
  test('strips a leading "#" from custom theme colors', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-theme-'));
    const file = path.join(dir, 'brand.json');
    fs.writeFileSync(file, JSON.stringify({ colors: { accent: '#0D9488' } }));

    const theme = loadThemeFile(file);
    assert.equal(theme.colors.accent, '0D9488');

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('defaults to extending "minimal" when "extends" is omitted', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-theme-'));
    const file = path.join(dir, 'brand.json');
    fs.writeFileSync(file, JSON.stringify({ colors: { accent: 'ABCDEF' } }));

    const theme = loadThemeFile(file);
    assert.equal(theme.colors.accent, 'ABCDEF');
    assert.equal(theme.colors.body, getTheme('minimal').colors.body);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('throws a clear error for invalid JSON', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-theme-'));
    const file = path.join(dir, 'brand.json');
    fs.writeFileSync(file, '{ not valid json');

    assert.throws(() => loadThemeFile(file), /Could not parse theme file/);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
