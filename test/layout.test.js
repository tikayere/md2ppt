import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { planSlide, estimateElementHeight, CONTENT_Y, BOTTOM_MARGIN } from '../src/layout/index.js';
import { createSlide } from '../src/ast/index.js';
import { getTheme } from '../src/themes/index.js';

const theme = getTheme('minimal');
const geom = { sw: 13.33, sh: 7.5 };

describe('planSlide — generic templates', () => {
  test('a title slide with no body has one page and no bodyPages', () => {
    const slide = createSlide({ type: 'title', title: 'Deck' });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.template, 'title');
    assert.deepEqual(plan.bodyPages, []);
  });

  test('a title slide with body content gets bodyPages', () => {
    const slide = createSlide({ type: 'title', title: 'Deck', blocks: [{ type: 'paragraph', text: 'hi' }] });
    const plan = planSlide(slide, theme, geom);
    assert.ok(plan.bodyPages.length >= 1);
  });

  test('a lone quote block picks the quote template', () => {
    const slide = createSlide({ title: 'X', blocks: [{ type: 'quote', text: 'hello' }] });
    assert.equal(planSlide(slide, theme, geom).template, 'quote');
  });

  test('a lone image picks image-full', () => {
    const slide = createSlide({ title: 'X', blocks: [{ type: 'image', src: 'a.png' }] });
    assert.equal(planSlide(slide, theme, geom).template, 'image-full');
  });

  test('an image alongside other content picks image-left', () => {
    const slide = createSlide({
      title: 'X',
      blocks: [{ type: 'image', src: 'a.png' }, { type: 'paragraph', text: 'caption' }],
    });
    assert.equal(planSlide(slide, theme, geom).template, 'image-left');
  });

  test('everything else falls back to flow, one page when it fits', () => {
    const slide = createSlide({ title: 'X', blocks: [{ type: 'paragraph', text: 'short' }] });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.template, 'flow');
    assert.equal(plan.pages.length, 1);
  });

  test('a long list paginates onto more than one flow page', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ text: `Item ${i} with enough filler text to force wrapping across lines` }));
    const slide = createSlide({ title: 'Long', blocks: [{ type: 'list', items }] });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.template, 'flow');
    assert.ok(plan.pages.length > 1);
    // Every item placed on some page, none dropped.
    const allBlocks = plan.pages.flatMap((p) => p.placements.map((pl) => pl.block));
    const totalItems = allBlocks.reduce((n, b) => n + (b.items?.length || 0), 0);
    assert.equal(totalItems, 40);
  });
});

describe('planSlide — semantic templates', () => {
  test('agenda places one row per item within the slide bounds', () => {
    const items = [{ text: 'Intro' }, { text: 'Demo' }, { text: 'Q&A' }];
    const slide = createSlide({ title: 'Agenda', semanticType: 'agenda', semanticData: { items } });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.template, 'agenda');
    assert.equal(plan.pages[0].placements.length, 3);
    plan.pages[0].placements.forEach((p) => assert.ok(p.y + p.h <= geom.sh));
  });

  test('timeline uses a horizontal layout for a small item count', () => {
    const items = [{ marker: '2022', text: 'A' }, { marker: '2023', text: 'B' }];
    const slide = createSlide({ title: 'Timeline', semanticType: 'timeline', semanticData: { items } });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.pages[0].orientation, 'horizontal');
    assert.equal(plan.pages[0].placements.length, 2);
  });

  test('timeline switches to a vertical layout for many items', () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ marker: `${2020 + i}`, text: `Event ${i}` }));
    const slide = createSlide({ title: 'Timeline', semanticType: 'timeline', semanticData: { items } });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.pages[0].orientation, 'vertical');
  });

  test('quiz plans one placement per option', () => {
    const data = { question: 'Q?', options: [{ text: 'A', correct: true }, { text: 'B', correct: false }] };
    const slide = createSlide({ title: 'Quiz', semanticType: 'quiz', semanticData: data });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.pages[0].placements.length, 2);
  });

  test('columns splits width evenly across N columns', () => {
    const data = { columns: [[{ type: 'paragraph', text: 'a' }], [{ type: 'paragraph', text: 'b' }]] };
    const slide = createSlide({ title: 'Cols', semanticType: 'columns', semanticData: data });
    const plan = planSlide(slide, theme, geom);
    const xs = [...new Set(plan.pages[0].placements.map((p) => p.column))];
    assert.deepEqual(xs.sort(), [0, 1]);
  });

  test('grid lays out cells honoring an explicit "cols" count', () => {
    const data = { cols: 3, items: [[], [], []] };
    const slide = createSlide({ title: 'Grid', semanticType: 'grid', semanticData: data });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.pages[0].cols, 3);
    assert.equal(plan.pages[0].rows, 1);
    assert.equal(plan.pages[0].cells.length, 3);
  });

  test('walkthrough produces one page per step', () => {
    const data = { lang: 'js', code: 'a\nb', steps: [{ from: 1, to: 1, caption: 'x' }, { from: 2, to: 2, caption: 'y' }] };
    const slide = createSlide({ title: 'WT', semanticType: 'walkthrough', semanticData: data });
    const plan = planSlide(slide, theme, geom);
    assert.equal(plan.pages.length, 2);
    assert.equal(plan.pages[0].step.caption, 'x');
    assert.equal(plan.pages[1].step.caption, 'y');
  });
});

describe('estimateElementHeight', () => {
  test('grows with content length for a paragraph', () => {
    const short = estimateElementHeight({ type: 'paragraph', text: 'short' }, 10, theme);
    const long = estimateElementHeight({ type: 'paragraph', text: 'x'.repeat(500) }, 10, theme);
    assert.ok(long > short);
  });

  test('content area constants are within the slide bounds', () => {
    assert.ok(CONTENT_Y > 0 && CONTENT_Y < geom.sh);
    assert.ok(BOTTOM_MARGIN > 0 && BOTTOM_MARGIN < geom.sh);
  });
});
