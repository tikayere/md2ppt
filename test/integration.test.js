import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import JSZip from 'jszip';
import { compile } from '../src/compile.js';

async function readSlideTexts(pptxPath) {
  const buf = fs.readFileSync(pptxPath);
  const zip = await JSZip.loadAsync(buf);
  const slideFiles = Object.keys(zip.files)
    .filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/)[1]);
      const nb = Number(b.match(/slide(\d+)\.xml/)[1]);
      return na - nb;
    });

  const slides = [];
  for (const f of slideFiles) {
    const xml = await zip.files[f].async('string');
    const texts = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]);
    slides.push({ file: f, xml, texts });
  }
  return slides;
}

// Deck-wide chrome (logo/footer/slide-number) is now defined once on a
// Slide Master/Layout (src/render/pptxgenjs/masters.js) rather than drawn
// per-slide, so tests that check for it need to follow the slide's own
// slideLayout relationship rather than grepping the slide's own XML.
async function readSlideLayout(zip, slideFile) {
  const slideNum = slideFile.match(/slide(\d+)\.xml/)[1];
  const rels = await zip.files[`ppt/slides/_rels/slide${slideNum}.xml.rels`].async('string');
  const m = rels.match(/Target="\.\.\/slideLayouts\/(slideLayout\d+\.xml)"/);
  if (!m) return null;
  return zip.files[`ppt/slideLayouts/${m[1]}`].async('string');
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slidecraft-int-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

describe('end-to-end conversion', () => {
  test('a simple deck converts to a valid, well-formed pptx', () => withTempDir(async (dir) => {
    const md = [
      '# Test Deck',
      '## A subtitle',
      '',
      '---',
      '',
      '# Intro',
      '',
      'An intro paragraph.',
      '',
      '- point one',
      '- point two',
    ].join('\n');
    const mdPath = path.join(dir, 'in.md');
    const outPath = path.join(dir, 'out.pptx');
    fs.writeFileSync(mdPath, md);

    const result = await compile(mdPath, outPath, { theme: 'minimal', layout: 'wide' });
    assert.equal(result.slides, 2);
    assert.ok(fs.existsSync(outPath));

    const slides = await readSlideTexts(outPath);
    assert.equal(slides.length, 2);
    assert.ok(slides[0].texts.includes('Test Deck'));
    assert.ok(slides[1].texts.includes('Intro'));
    assert.ok(slides[1].texts.some(t => t.includes('intro paragraph')));
    assert.ok(slides[1].texts.some(t => t.includes('point one')));
  }));

  // Regression test for the table-cell crash: this used to throw
  // "itext.text.includes is not a function" for any table with content.
  test('a slide containing a table converts without throwing', () => withTempDir(async (dir) => {
    const md = [
      '# Deck Title',
      '',
      '---',
      '',
      '# Table Slide',
      '',
      '| Name | Score |',
      '|---|---:|',
      '| Alice | 10 |',
      '| Bob | 20 |',
    ].join('\n');
    const mdPath = path.join(dir, 'in.md');
    const outPath = path.join(dir, 'out.pptx');
    fs.writeFileSync(mdPath, md);

    await compile(mdPath, outPath, {});
    const slides = await readSlideTexts(outPath);
    assert.ok(slides[1].texts.includes('Alice'));
    assert.ok(slides[1].texts.includes('20'));
  }));

  // Regression test for the silent-content-drop bug: a slide with more
  // content than fits must spill onto a "(cont.)" slide instead of losing
  // the overflow.
  test('overflowing list content continues onto a "(cont.)" slide', () => withTempDir(async (dir) => {
    const items = Array.from({ length: 40 }, (_, i) =>
      `- Item ${i + 1} with a decent amount of descriptive filler text to force wrapping`);
    const md = ['# Long List', '', ...items].join('\n');
    const mdPath = path.join(dir, 'in.md');
    const outPath = path.join(dir, 'out.pptx');
    fs.writeFileSync(mdPath, md);

    await compile(mdPath, outPath, { layout: 'standard' });
    const slides = await readSlideTexts(outPath);
    assert.ok(slides.length > 1, 'expected pagination to produce more than one slide');
    assert.ok(slides.some(s => s.texts.some(t => t.includes('(cont.)'))));
    // Nothing gets lost: every item should appear somewhere across the slides
    const allText = slides.flatMap(s => s.texts).join(' | ');
    for (let i = 1; i <= 40; i++) {
      assert.ok(allText.includes(`Item ${i} `), `Item ${i} missing from output`);
    }
  }));

  test('footer, logo, and slide numbers render when configured', () => withTempDir(async (dir) => {
    const md = ['# Deck', '', '---', '', '# Second', '', 'Body text.'].join('\n');
    const mdPath = path.join(dir, 'in.md');
    const outPath = path.join(dir, 'out.pptx');
    const logoPath = path.join(dir, 'logo.png');
    // Minimal valid 1x1 PNG
    fs.writeFileSync(logoPath, Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415478da6360606060000000050001a5f645400000000049454e44ae426082',
      'hex',
    ));
    fs.writeFileSync(mdPath, md);

    await compile(mdPath, outPath, { footer: 'Acme Corp', logo: logoPath });

    const buf = fs.readFileSync(outPath);
    const zip = await JSZip.loadAsync(buf);
    const layout = await readSlideLayout(zip, 'ppt/slides/slide2.xml');
    assert.match(layout, /Acme Corp/);
    assert.match(layout, /sldNum/);
    const media = Object.keys(zip.files).filter(f => f.startsWith('ppt/media/'));
    assert.ok(media.length >= 1, 'expected the logo to be embedded as media');
  }));

  test('--no-slide-numbers suppresses the slide number field', () => withTempDir(async (dir) => {
    const md = ['# Deck', '', '---', '', '# Second', '', 'Body text.'].join('\n');
    const mdPath = path.join(dir, 'in.md');
    const outPath = path.join(dir, 'out.pptx');
    fs.writeFileSync(mdPath, md);

    await compile(mdPath, outPath, { slideNumbers: false });

    const buf = fs.readFileSync(outPath);
    const zip = await JSZip.loadAsync(buf);
    const layout = await readSlideLayout(zip, 'ppt/slides/slide2.xml');
    assert.doesNotMatch(layout, /sldNum/);
  }));

  test('throws a clear error for a missing input file', async () => {
    await assert.rejects(
      () => compile('/no/such/file.md', '/tmp/out.pptx', {}),
      /Input file not found/,
    );
  });

  // Regression test: renderTitleSlide only ever rendered slide.title /
  // slide.subtitle — any body content on the very first slide (which the
  // parser always types as "title" once its first line is "# Heading")
  // was silently dropped since the title-slide layout never looked at
  // slide.body at all.
  test('body content on the title slide (beyond title/subtitle) is not dropped', () => withTempDir(async (dir) => {
    const md = [
      '# Deck Title',
      '## Subtitle',
      '',
      '| Name | Score |',
      '|---|---:|',
      '| Alice | 10 |',
    ].join('\n');
    const mdPath = path.join(dir, 'in.md');
    const outPath = path.join(dir, 'out.pptx');
    fs.writeFileSync(mdPath, md);

    await compile(mdPath, outPath, {});
    const slides = await readSlideTexts(outPath);
    assert.ok(slides.length >= 2, 'expected the table to spill onto a slide after the title slide');
    assert.ok(slides[0].texts.includes('Deck Title'));
    assert.ok(slides[1].texts.includes('Alice'));
  }));
});

describe('end-to-end conversion (diagrams)', () => {
  // Slower — may drive a real headless Chrome via mmdc if it's installed,
  // or exercise the placeholder fallback path if it isn't. Either way this
  // must not throw and must produce a real slide with an embedded image.
  test('a slide with a mermaid diagram converts without throwing', { timeout: 90000 }, () => withTempDir(async (dir) => {
    const md = ['# Diagram', '', '```mermaid', 'flowchart LR', '  A --> B', '```'].join('\n');
    const mdPath = path.join(dir, 'in.md');
    const outPath = path.join(dir, 'out.pptx');
    fs.writeFileSync(mdPath, md);

    await compile(mdPath, outPath, { theme: 'dark' });

    const buf = fs.readFileSync(outPath);
    const zip = await JSZip.loadAsync(buf);
    const media = Object.keys(zip.files).filter(f => f.startsWith('ppt/media/'));
    assert.ok(media.length >= 1, 'expected the diagram to be embedded as media');
  }));
});
