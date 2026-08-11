// Render-XML snapshot tests — a regression guard for exactly the kind of
// bug the "list/bullet styling and spacing" pass turned up (CHANGES.md):
// passing pptxgenjs a bullet shape it silently drops instead of an error,
// a paragraph-spacing value quietly landing on the wrong run, etc. Those
// don't throw and don't fail an assertion that only checks slide *text* —
// the deck "renders fine", it just looks wrong. Snapshotting the actual
// generated `<a:pPr>`/`<a:buChar>`/`<a:lnSpc>`/… XML for a handful of
// fixtures catches any unintended change to that output, whether or not
// anyone thought to write an assertion for the specific attribute that
// moved.
//
// This is NOT a substitute for the targeted unit/integration tests
// elsewhere in test/ — it's a tripwire. A failure here means "the output
// changed", not "the output is wrong"; the fix is either to fix the
// regression, or (if the change was intentional — a deliberate styling
// tweak) to re-run with UPDATE_SNAPSHOTS=1 and commit the updated
// .snap file after actually reviewing the diff.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { compile } from '../src/compile.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures/snapshot');
const SNAPSHOTS_DIR = path.join(FIXTURES_DIR, '__snapshots__');
const UPDATE = process.env.UPDATE_SNAPSHOTS === '1';

// Pretty-prints pptxgenjs's single-line slide XML (one newline per tag) so
// a mismatch shows a readable, line-level diff instead of one enormous line.
function prettyXml(xml) {
  return xml.replace(/></g, '>\n<');
}

async function renderSlideXml(mdFile, opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-snap-'));
  try {
    const mdPath = path.join(FIXTURES_DIR, mdFile);
    const outPath = path.join(dir, 'out.pptx');
    await compile(mdPath, outPath, opts);

    const buf = fs.readFileSync(outPath);
    const zip = await JSZip.loadAsync(buf);
    const slideFiles = Object.keys(zip.files)
      .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
      .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));

    const parts = [];
    for (const f of slideFiles) {
      const xml = await zip.files[f].async('string');
      parts.push(`===== ${f} =====\n${prettyXml(xml)}`);
    }
    return parts.join('\n\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function assertSnapshot(name, actual) {
  const snapPath = path.join(SNAPSHOTS_DIR, `${name}.snap`);

  if (UPDATE || !fs.existsSync(snapPath)) {
    fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
    fs.writeFileSync(snapPath, actual, 'utf8');
    assert.ok(
      UPDATE,
      `No snapshot existed for "${name}" — wrote one to test/fixtures/snapshot/__snapshots__/${name}.snap. ` +
        `Review it, then re-run to confirm, and commit the file.`,
    );
    return;
  }

  const expected = fs.readFileSync(snapPath, 'utf8');
  if (actual === expected) return;

  const a = actual.split('\n');
  const e = expected.split('\n');
  let firstDiff = -1;
  for (let i = 0; i < Math.max(a.length, e.length); i++) {
    if (a[i] !== e[i]) {
      firstDiff = i;
      break;
    }
  }
  const context = firstDiff === -1
    ? ''
    : `\nFirst difference at line ${firstDiff + 1}:\n  expected: ${e[firstDiff] ?? '(nothing — actual has more lines)'}\n  actual:   ${a[firstDiff] ?? '(nothing — actual has fewer lines)'}`;

  assert.fail(
    `Rendered XML for "${name}" no longer matches its committed snapshot (${e.length} → ${a.length} lines).${context}\n` +
      `If this is an intentional change, re-run with UPDATE_SNAPSHOTS=1 and commit the updated .snap file.`,
  );
}

describe('render snapshots (regression guard for layout/spacing/styling)', () => {
  const cases = [
    { name: 'lists-minimal', md: 'lists.md', opts: { theme: 'minimal', layout: 'wide' } },
    { name: 'lists-dark', md: 'lists.md', opts: { theme: 'dark', layout: 'wide' } },
    { name: 'code-minimal', md: 'code.md', opts: { theme: 'minimal', layout: 'wide' } },
    { name: 'code-dark', md: 'code.md', opts: { theme: 'dark', layout: 'wide' } },
    { name: 'table-minimal', md: 'table.md', opts: { theme: 'minimal', layout: 'wide' } },
    { name: 'columns-minimal', md: 'columns.md', opts: { theme: 'minimal', layout: 'wide' } },
    { name: 'grid-minimal', md: 'grid.md', opts: { theme: 'minimal', layout: 'wide' } },
    { name: 'quote-callout-minimal', md: 'quote-callout.md', opts: { theme: 'minimal', layout: 'wide' } },
  ];

  for (const c of cases) {
    test(c.name, async () => {
      const actual = await renderSlideXml(c.md, c.opts);
      assertSnapshot(c.name, actual);
    });
  }

  test('rendering the same input twice is byte-identical (no hidden nondeterminism)', async () => {
    const opts = { theme: 'minimal', layout: 'wide' };
    const first = await renderSlideXml('lists.md', opts);
    const second = await renderSlideXml('lists.md', opts);
    assert.equal(first, second);
  });
});
