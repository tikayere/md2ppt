import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown } from '../src/parser/index.js';

describe('slide splitting', () => {
  test('splits on "---" separators', () => {
    const slides = parseMarkdown('# One\n\n---\n\n# Two\n\n---\n\n# Three');
    assert.equal(slides.length, 3);
  });

  test('splits on "<!-- slide -->" comments', () => {
    const slides = parseMarkdown('# One\n\n<!-- slide -->\n\n# Two');
    assert.equal(slides.length, 2);
  });

  // Regression test: an earlier version split on every blank line ("\n\n"),
  // which shredded a single slide's paragraph + list into two separate
  // slides. A normal paragraph break must NOT create a new slide.
  test('does not split on a plain blank line between paragraph and list', () => {
    const md = [
      '# Title',
      '',
      'An intro paragraph.',
      '',
      '- item one',
      '- item two',
    ].join('\n');
    const slides = parseMarkdown(md);
    assert.equal(slides.length, 1);
    assert.equal(slides[0].blocks.length, 2);
    assert.equal(slides[0].blocks[0].type, 'paragraph');
    assert.equal(slides[0].blocks[1].type, 'list');
  });

  test('does not split on a "---" that appears inside a fenced code block', () => {
    const md = ['# Title', '', '```text', 'a', '---', 'b', '```'].join('\n');
    const slides = parseMarkdown(md);
    assert.equal(slides.length, 1);
    assert.equal(slides[0].blocks[0].type, 'code');
    assert.match(slides[0].blocks[0].code, /---/);
  });

  test('a slide with more than one element renders none of them dropped', () => {
    const md = [
      '# Diagram Slide',
      '',
      'Caption before.',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
      'Caption after.',
    ].join('\n');
    const slides = parseMarkdown(md);
    assert.equal(slides.length, 1);
    const types = slides[0].blocks.map(e => e.type);
    assert.deepEqual(types, ['paragraph', 'mermaid', 'paragraph']);
  });
});

describe('title / section slides', () => {
  test('first "# Heading" becomes a title slide with subtitle', () => {
    const slides = parseMarkdown('# My Talk\n## A subtitle\n\n---\n\n# Next Slide\n\nBody text.');
    assert.equal(slides[0].type, 'title');
    assert.equal(slides[0].title, 'My Talk');
    assert.match(slides[0].subtitle, /A subtitle/);
  });

  test('a lone "# Heading" with no body becomes a section divider', () => {
    const slides = parseMarkdown('# Title\n\n---\n\n# Section Only\n\n---\n\n# Real Slide\n\nSome content here.');
    const section = slides.find(s => s.title === 'Section Only');
    assert.equal(section.type, 'section');
  });

  test('a short plain-text line under a heading still becomes a subtitle', () => {
    const slides = parseMarkdown('# Title\n\n---\n\n# Overview\n\nA quick one-line summary.');
    const slide = slides.find(s => s.title === 'Overview');
    assert.equal(slide.type, 'section');
    assert.match(slide.subtitle, /A quick one-line summary/);
  });

  // Regression test: a heading directly followed by exactly one more line
  // (three raw lines total: heading, blank, content) used to always be
  // misread as "section + subtitle" chrome by a raw line-count heuristic —
  // even when that one line was a real content block like an image or a
  // blockquote, which then silently vanished (see CHANGES.md).
  test('a lone image directly under a heading is not swallowed as a subtitle', () => {
    const slides = parseMarkdown('# Title\n\n---\n\n# Full-Bleed Image\n\n![alt](photo.png)');
    const slide = slides.find(s => s.title === 'Full-Bleed Image');
    assert.equal(slide.type, 'content');
    assert.deepEqual(slide.blocks.map(b => b.type), ['image']);
  });

  test('a lone blockquote directly under a heading is not swallowed as a subtitle', () => {
    const slides = parseMarkdown('# Title\n\n---\n\n# Da Vinci\n\n> Simplicity is the ultimate sophistication.');
    const slide = slides.find(s => s.title === 'Da Vinci');
    assert.equal(slide.type, 'content');
    assert.deepEqual(slide.blocks.map(b => b.type), ['quote']);
  });
});

describe('GFM tables', () => {
  test('parses headers, rows, and column alignment', () => {
    const md = [
      '# T',
      '',
      '| Name | Amount | Right |',
      '|:---|:---:|---:|',
      '| Alice | 10 | 1 |',
      '| Bob | 20 | 2 |',
    ].join('\n');
    const slides = parseMarkdown(md);
    const table = slides[0].blocks.find(e => e.type === 'table');
    assert.ok(table);
    assert.deepEqual(table.aligns, ['left', 'center', 'right']);
    assert.equal(table.headers[0].text, 'Name');
    assert.equal(table.rows.length, 2);
    assert.equal(table.rows[0][0].text, 'Alice');
  });

  test('supports an escaped pipe inside a cell', () => {
    const md = ['# T', '', '| A | B |', '|---|---|', '| x \\| y | z |'].join('\n');
    const slides = parseMarkdown(md);
    const table = slides[0].blocks.find(e => e.type === 'table');
    assert.equal(table.rows[0][0].text, 'x | y');
  });

  // Regression test for the crash fixed previously: table cells must
  // resolve to plain strings/runs, never a bare {html,text,runs} object.
  test('table cell text is always a string', () => {
    const md = ['# T', '', '| A |', '|---|', '| **bold** text |'].join('\n');
    const slides = parseMarkdown(md);
    const table = slides[0].blocks.find(e => e.type === 'table');
    assert.equal(typeof table.rows[0][0].text, 'string');
    assert.equal(table.rows[0][0].text, 'bold text');
  });
});

describe('lists', () => {
  test('auto-detects a 4-space nesting unit', () => {
    const md = ['# T', '', '- top', '    - nested once', '        - nested twice'].join('\n');
    const slides = parseMarkdown(md);
    const list = slides[0].blocks.find(e => e.type === 'list');
    assert.deepEqual(list.items.map(i => i.indent), [0, 1, 2]);
  });

  test('auto-detects a 2-space nesting unit', () => {
    const md = ['# T', '', '- top', '  - nested once', '    - nested twice'].join('\n');
    const slides = parseMarkdown(md);
    const list = slides[0].blocks.find(e => e.type === 'list');
    assert.deepEqual(list.items.map(i => i.indent), [0, 1, 2]);
  });
});

describe('inline formatting', () => {
  test('bold, italic, strike, code all convert', () => {
    const md = ['# T', '', '**bold** *italic* ~~strike~~ `code`'].join('\n');
    const slides = parseMarkdown(md);
    const p = slides[0].blocks.find(e => e.type === 'paragraph');
    assert.match(p.html, /<b>bold<\/b>/);
    assert.match(p.html, /<i>italic<\/i>/);
    assert.match(p.html, /<s>strike<\/s>/);
    assert.match(p.html, /<code>code<\/code>/);
  });

  test('backslash-escaped punctuation is taken literally, not as markup', () => {
    const md = ['# T', '', 'literal \\*asterisks\\* and \\_underscores\\_'].join('\n');
    const slides = parseMarkdown(md);
    const p = slides[0].blocks.find(e => e.type === 'paragraph');
    assert.equal(p.text, 'literal *asterisks* and _underscores_');
    assert.ok(!p.html.includes('<i>'));
    assert.ok(!p.html.includes('<b>'));
  });

  test('a markdown link with an underscore in the URL is not corrupted', () => {
    const md = ['# T', '', '[a link](https://example.com/a_b_c)'].join('\n');
    const slides = parseMarkdown(md);
    const p = slides[0].blocks.find(e => e.type === 'paragraph');
    assert.match(p.html, /<a href="https:\/\/example\.com\/a_b_c">a link<\/a>/);
  });

  test('an autolink <https://...> becomes a link', () => {
    const md = ['# T', '', 'See <https://example.com/x_y> for details.'].join('\n');
    const slides = parseMarkdown(md);
    const p = slides[0].blocks.find(e => e.type === 'paragraph');
    assert.match(p.html, /<a href="https:\/\/example\.com\/x_y">https:\/\/example\.com\/x_y<\/a>/);
  });

  // Regression test: an unrecognized "<...>" used to vanish entirely
  // (parseInlineToTextRuns' tokenizer only matches "<" as one of our own
  // known tags or as part of a "no-<" text run — anything else disappears).
  test('a stray "<" that is not a recognized tag or autolink is preserved', () => {
    const md = ['# T', '', '3 < 5 and 5 > 3'].join('\n');
    const slides = parseMarkdown(md);
    const p = slides[0].blocks.find(e => e.type === 'paragraph');
    assert.equal(p.text, '3 < 5 and 5 > 3');
  });

  test('inline math converts to a Unicode approximation, not raw LaTeX', () => {
    const md = ['# T', '', 'the value $\\alpha_i^2$ matters'].join('\n');
    const slides = parseMarkdown(md);
    const p = slides[0].blocks.find(e => e.type === 'paragraph');
    assert.equal(p.text, 'the value αᵢ² matters');
  });
});

describe('math blocks', () => {
  test('a display math block ($$...$$) becomes its own math element', () => {
    const md = ['# T', '', '$$E = mc^2$$'].join('\n');
    const slides = parseMarkdown(md);
    const math = slides[0].blocks.find(e => e.type === 'math');
    assert.ok(math);
    assert.equal(math.display, true);
    assert.equal(math.expr, 'E = mc^2');
  });

  test('a formula alone on its own line ($...$) is promoted to a math element', () => {
    const md = ['# T', '', '$E = mc^2$'].join('\n');
    const slides = parseMarkdown(md);
    const math = slides[0].blocks.find(e => e.type === 'math');
    assert.ok(math);
    assert.equal(math.display, false);
  });
});

describe('callouts, notes, task lists', () => {
  test('parses a callout block', () => {
    const md = ['# T', '', ':::warning', 'Watch out.', ':::'].join('\n');
    const slides = parseMarkdown(md);
    const callout = slides[0].blocks.find(e => e.type === 'callout');
    assert.equal(callout.calloutType, 'warning');
    assert.equal(callout.text, 'Watch out.');
  });

  test('parses speaker notes separately from slide body', () => {
    const md = ['# T', '', 'Visible body.', '', ':::notes', 'Hidden note.', ':::'].join('\n');
    const slides = parseMarkdown(md);
    assert.equal(slides[0].notes, 'Hidden note.');
    assert.ok(!slides[0].raw.includes('Hidden note'));
  });

  test('parses a task list with checked/unchecked items', () => {
    const md = ['# T', '', '- [x] done', '- [ ] not done'].join('\n');
    const slides = parseMarkdown(md);
    const tasks = slides[0].blocks.find(e => e.type === 'tasklist');
    assert.deepEqual(tasks.items.map(i => i.checked), [true, false]);
  });
});

describe('columns/grid weights', () => {
  test('parses "weights" from a quoted attribute', () => {
    const md = ['# T', '', ':::columns weights="2,1"', 'Left', '---', 'Right', ':::'].join('\n');
    const slides = parseMarkdown(md);
    const columns = slides[0].blocks.find(e => e.type === 'columns');
    assert.deepEqual(columns.weights, [2, 1]);
    assert.equal(columns.columns.length, 2);
  });

  test('parses a bare comma-list positional as weights', () => {
    const md = ['# T', '', ':::grid cols=2 3,1', 'A', '---', 'B', ':::'].join('\n');
    const slides = parseMarkdown(md);
    const grid = slides[0].blocks.find(e => e.type === 'grid');
    assert.deepEqual(grid.weights, [3, 1]);
    assert.equal(grid.cols, 2);
  });

  test('weights is null when not specified (even shares)', () => {
    const md = ['# T', '', ':::columns', 'Left', '---', 'Right', ':::'].join('\n');
    const slides = parseMarkdown(md);
    const columns = slides[0].blocks.find(e => e.type === 'columns');
    assert.equal(columns.weights, null);
  });

  test('a non-numeric bare positional is not mistaken for weights', () => {
    const md = ['# T', '', ':::grid cols=2 somelabel', 'A', '---', 'B', ':::'].join('\n');
    const slides = parseMarkdown(md);
    const grid = slides[0].blocks.find(e => e.type === 'grid');
    assert.equal(grid.weights, null);
  });
});

describe(':::table directive', () => {
  test('parses "compact" and defaults zebra to on', () => {
    const md = ['# T', '', ':::table compact', '| A | B |', '|---|---|', '| 1 | 2 |', ':::'].join('\n');
    const slides = parseMarkdown(md);
    const table = slides[0].blocks.find(e => e.type === 'table');
    assert.equal(table.compact, true);
    assert.equal(table.zebra, true);
    assert.equal(table.rows.length, 1);
  });

  test('"zebra=false" turns off row striping', () => {
    const md = ['# T', '', ':::table zebra=false', '| A | B |', '|---|---|', '| 1 | 2 |', ':::'].join('\n');
    const slides = parseMarkdown(md);
    const table = slides[0].blocks.find(e => e.type === 'table');
    assert.equal(table.compact, false);
    assert.equal(table.zebra, false);
  });

  test('a plain GFM table (no directive) gets neither flag set', () => {
    const md = ['# T', '', '| A | B |', '|---|---|', '| 1 | 2 |'].join('\n');
    const slides = parseMarkdown(md);
    const table = slides[0].blocks.find(e => e.type === 'table');
    assert.equal(table.compact, undefined);
    assert.equal(table.zebra, undefined);
  });
});
