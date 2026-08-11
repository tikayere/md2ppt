import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { classifySlide } from '../src/semantic/index.js';
import { createSlide } from '../src/ast/index.js';

describe('classifySlide', () => {
  test('a slide whose only block is a directive block inherits its type', () => {
    const quizBlock = { type: 'quiz', question: 'Q?', options: [] };
    const slide = createSlide({ title: 'Pop Quiz', blocks: [quizBlock] });
    const result = classifySlide(slide);
    assert.equal(result.semanticType, 'quiz');
    assert.equal(result.semanticData, quizBlock);
  });

  test('"Agenda"-titled slide with a single list becomes an agenda', () => {
    const list = { type: 'list', items: [{ text: 'Intro' }, { text: 'Demo' }] };
    const slide = createSlide({ title: 'Agenda', blocks: [list] });
    const result = classifySlide(slide);
    assert.equal(result.semanticType, 'agenda');
    assert.equal(result.semanticData.items, list.items);
  });

  test('"Outline"/"Contents" titles are also recognized as agenda', () => {
    const list = { type: 'list', items: [{ text: 'A' }] };
    assert.equal(classifySlide(createSlide({ title: 'Outline', blocks: [list] })).semanticType, 'agenda');
    assert.equal(classifySlide(createSlide({ title: 'Contents', blocks: [list] })).semanticType, 'agenda');
  });

  test('an "Agenda"-titled slide without a list body is not classified', () => {
    const slide = createSlide({ title: 'Agenda', blocks: [{ type: 'paragraph', text: 'no list here' }] });
    assert.equal(classifySlide(slide), null);
  });

  test('"Timeline"-titled slide with "year text" list items becomes a timeline', () => {
    const list = { type: 'list', items: [{ text: '2022 Started' }, { text: '2023 Grew' }] };
    const slide = createSlide({ title: 'Timeline', blocks: [list] });
    const result = classifySlide(slide);
    assert.equal(result.semanticType, 'timeline');
    assert.deepEqual(result.semanticData.items, [
      { marker: '2022', text: 'Started' },
      { marker: '2023', text: 'Grew' },
    ]);
  });

  test('a "Timeline"-titled slide whose list items have no "marker text" split is not classified', () => {
    const list = { type: 'list', items: [{ text: 'singleword' }] };
    const slide = createSlide({ title: 'Timeline', blocks: [list] });
    assert.equal(classifySlide(slide), null);
  });

  test('a generic content slide is not classified', () => {
    const slide = createSlide({ title: 'Normal Slide', blocks: [{ type: 'paragraph', text: 'hi' }] });
    assert.equal(classifySlide(slide), null);
  });
});
