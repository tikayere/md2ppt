import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDirectives,
  isDirectivePlaceholder,
  splitSegments,
  parseChartBody,
  parseQuizBody,
  parseGalleryBody,
  parseWalkthroughBody,
  parseTimelineBody,
  parseVideoBody,
} from '../src/directives/index.js';

describe('extractDirectives', () => {
  test('replaces a directive block with a single placeholder line', () => {
    const { text, directives } = extractDirectives('# T\n\n:::info\nHello\n:::\n');
    assert.equal(directives.size, 1);
    const [id, d] = [...directives.entries()][0];
    assert.equal(d.type, 'info');
    assert.equal(d.body, 'Hello');
    assert.ok(isDirectivePlaceholder(text.split('\n').find((l) => isDirectivePlaceholder(l))));
  });

  test('parses trailing attributes (positional and key=value)', () => {
    const { directives } = extractDirectives(':::chart bar title="Q3 Revenue"\ndata\n:::');
    const d = [...directives.values()][0];
    assert.equal(d.attrs._[0], 'bar');
    assert.equal(d.attrs.title, 'Q3 Revenue');
  });

  test('does not mistake a lone "---" inside a directive body for a slide separator', () => {
    const { text } = extractDirectives(':::columns\nLeft\n---\nRight\n:::');
    assert.ok(!text.includes('\n---\n'));
  });

  test('ignores a "::: " that appears inside a fenced code block', () => {
    const { directives } = extractDirectives('```text\n:::notreal\n```\n');
    assert.equal(directives.size, 0);
  });

  test('flushes an unterminated directive rather than swallowing the rest of the document', () => {
    const { text } = extractDirectives(':::info\nunterminated');
    assert.match(text, /unterminated/);
  });
});

describe('splitSegments', () => {
  test('splits on a lone "---" line into trimmed segments', () => {
    const segments = splitSegments('a\nb\n---\nc\n---\nd\ne');
    assert.deepEqual(segments, ['a\nb', 'c', 'd\ne']);
  });
});

describe('parseChartBody', () => {
  test('parses CSV rows into named series', () => {
    const { chartType, title, series } = parseChartBody(
      { _: ['bar'], title: 'Revenue' },
      ',Revenue,Cost\nQ1,3.2,1.1\nQ2,4.1,1.4',
    );
    assert.equal(chartType, 'bar');
    assert.equal(title, 'Revenue');
    assert.equal(series.length, 2);
    assert.deepEqual(series[0], { name: 'Revenue', labels: ['Q1', 'Q2'], values: [3.2, 4.1] });
    assert.deepEqual(series[1].values, [1.1, 1.4]);
  });
});

describe('parseQuizBody', () => {
  test('splits question from options and marks the "*" option correct', () => {
    const { question, options } = parseQuizBody({}, 'Which planet is closest to the sun?\n* Mercury\n- Venus\n- Earth');
    assert.equal(question, 'Which planet is closest to the sun?');
    assert.deepEqual(options, [
      { correct: true, text: 'Mercury' },
      { correct: false, text: 'Venus' },
      { correct: false, text: 'Earth' },
    ]);
  });
});

describe('parseGalleryBody', () => {
  test('extracts every image and an explicit cols attribute', () => {
    const { cols, images } = parseGalleryBody({ cols: '2' }, '![A](a.png)\n![B](b.png)\n![C](c.png)');
    assert.equal(cols, 2);
    assert.deepEqual(images, [
      { alt: 'A', src: 'a.png' },
      { alt: 'B', src: 'b.png' },
      { alt: 'C', src: 'c.png' },
    ]);
  });
});

describe('parseWalkthroughBody', () => {
  test('extracts the fenced code block and step markers', () => {
    const body = '```js\nfunction add(a, b) {\n  return a + b;\n}\n```\n@1-1 signature\n@2 return sum';
    const { lang, code, steps } = parseWalkthroughBody({}, body);
    assert.equal(lang, 'js');
    assert.match(code, /function add/);
    assert.deepEqual(steps, [
      { from: 1, to: 1, caption: 'signature' },
      { from: 2, to: 2, caption: 'return sum' },
    ]);
  });

  test('defaults to a single whole-snippet step when no "@" markers are given', () => {
    const { steps } = parseWalkthroughBody({}, '```js\na\nb\n```');
    assert.deepEqual(steps, [{ from: 1, to: 2, caption: '' }]);
  });
});

describe('parseTimelineBody', () => {
  test('splits each line into a marker + text', () => {
    const { items } = parseTimelineBody({}, '2022 Started\n2023 Grew');
    assert.deepEqual(items, [
      { marker: '2022', text: 'Started' },
      { marker: '2023', text: 'Grew' },
    ]);
  });
});

describe('parseVideoBody', () => {
  test('flags a YouTube URL', () => {
    assert.equal(parseVideoBody({}, 'https://www.youtube.com/watch?v=abc').youtube, true);
  });

  test('does not flag a local file path', () => {
    assert.equal(parseVideoBody({}, './clip.mp4').youtube, false);
  });
});
