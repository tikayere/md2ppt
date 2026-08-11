import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { renderPreview, findSoffice, previewAvailable, _resetCacheForTests } from '../src/preview/index.js';

// Minimal single-page PDF (poppler/pdftoppm accepts it fine even with the
// bogus font reference inside — confirmed by hand against the real
// pdftoppm binary; only the page count/structure matters here).
const MINI_PDF = Buffer.from(
  '%PDF-1.4\n' +
  '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
  '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Resources<<>>/Contents 4 0 R>>endobj\n' +
  '4 0 obj<</Length 10>>stream\nBT ET\nendstream\nendobj\n' +
  'xref\n0 5\n0000000000 65535 f \ntrailer<</Size 5/Root 1 0 R>>\n%%EOF',
);

// A fake "soffice" that mimics just enough of the real CLI's behavior for
// renderPreview() to exercise its actual conversion pipeline (spawn the
// command, find the resulting "<stem>.pdf" in --outdir) without needing
// LibreOffice installed on the machine running the tests — same idea as
// src/plugins/mermaid.js's tests assuming an absent Puppeteer browser, just
// inverted: here the fake tool IS present, on purpose, deterministically.
function writeFakeSoffice(dir, pdfPath) {
  const scriptPath = path.join(dir, 'soffice');
  // POSIX sh only (no bash-only "${@: -1}" array slicing) — /bin/sh is
  // dash on some systems, which rejects that syntax outright.
  const script = [
    '#!/bin/sh',
    'outdir=""',
    'prev=""',
    'infile=""',
    'for a in "$@"; do',
    '  if [ "$prev" = "--outdir" ]; then outdir="$a"; fi',
    '  infile="$a"',
    '  prev="$a"',
    'done',
    'stem=$(basename "$infile" .pptx)',
    `cp "${pdfPath}" "$outdir/$stem.pdf"`,
    'exit 0',
  ].join('\n');
  fs.writeFileSync(scriptPath, script, { mode: 0o755 });
  return scriptPath;
}

describe('preview (no LibreOffice on PATH)', () => {
  let originalPath;
  let emptyBinDir;

  before(() => {
    originalPath = process.env.PATH;
    delete process.env.SLIDECRAFT_SOFFICE;
    delete process.env.SOFFICE_PATH;
    emptyBinDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-emptybin-'));
    process.env.PATH = emptyBinDir; // deliberately excludes any real soffice/libreoffice
    _resetCacheForTests();
  });

  after(() => {
    process.env.PATH = originalPath;
    fs.rmSync(emptyBinDir, { recursive: true, force: true });
    _resetCacheForTests();
  });

  test('findSoffice()/previewAvailable() report unavailable', () => {
    assert.equal(findSoffice(), null);
    assert.equal(previewAvailable(), false);
  });

  test('renderPreview() fails gracefully with an actionable reason', () => {
    const res = renderPreview('/nonexistent/deck.pptx', '/tmp/does-not-matter');
    assert.equal(res.ok, false);
    assert.match(res.reason, /LibreOffice/);
    assert.match(res.reason, /SLIDECRAFT_SOFFICE/);
  });
});

describe('preview (fake LibreOffice on PATH)', () => {
  let originalPath;
  let workDir;
  let fakePdf;

  before(() => {
    originalPath = process.env.PATH;
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-fakesoffice-'));
    fakePdf = path.join(workDir, 'canned.pdf');
    fs.writeFileSync(fakePdf, MINI_PDF);
    writeFakeSoffice(workDir, fakePdf);
    process.env.PATH = `${workDir}${path.delimiter}${originalPath}`;
    _resetCacheForTests();
  });

  after(() => {
    process.env.PATH = originalPath;
    fs.rmSync(workDir, { recursive: true, force: true });
    _resetCacheForTests();
  });

  test('findSoffice() resolves the fake binary', () => {
    const found = findSoffice();
    assert.ok(found);
    assert.ok(fs.existsSync(found));
  });

  test('rejects a .pptx path that does not exist', () => {
    const res = renderPreview(path.join(workDir, 'missing.pptx'), path.join(workDir, 'out'));
    assert.equal(res.ok, false);
    assert.match(res.reason, /does not exist/);
  });

  test('converts to PNG (or PDF, if pdftoppm is unavailable here) and writes real files', () => {
    const pptxPath = path.join(workDir, 'deck.pptx');
    fs.writeFileSync(pptxPath, 'not a real pptx — the fake soffice above never reads it');
    const outDir = path.join(workDir, 'preview-out');

    const res = renderPreview(pptxPath, outDir);
    assert.equal(res.ok, true);
    assert.ok(['png', 'pdf'].includes(res.kind));
    assert.ok(res.files.length >= 1);
    for (const f of res.files) {
      assert.ok(fs.existsSync(f), `expected ${f} to exist`);
      assert.ok(fs.statSync(f).size > 0);
    }
    if (res.kind === 'pdf') assert.match(res.note, /poppler-utils/);
  });
});
