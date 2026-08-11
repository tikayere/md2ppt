import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { diagramFenceLangs, renderDiagramBlock } from '../src/plugins/index.js';
import { getTheme } from '../src/themes/index.js';

const theme = getTheme('minimal');

function assertPngDataUri(dataUri) {
  assert.match(dataUri, /^image\/png;base64,/);
  const b64 = dataUri.replace('image/png;base64,', '');
  const buf = Buffer.from(b64, 'base64');
  // PNG magic bytes — this is the exact regression class fixed once already
  // for Mermaid (pptxgenjs silently discards SVG under Node; see
  // src/plugins/mermaid.js's header note), so every plugin's output —
  // happy path or placeholder fallback — must be real PNG, never SVG.
  assert.deepEqual(buf.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

describe('diagramFenceLangs', () => {
  test('registers mermaid plus the three new diagram plugins', () => {
    const langs = diagramFenceLangs();
    assert.ok(langs.includes('mermaid'));
    assert.ok(langs.includes('plantuml'));
    assert.ok(langs.includes('dot'));
    assert.ok(langs.includes('graphviz'));
    assert.ok(langs.includes('d2'));
  });
});

describe('diagram plugin fallback (tool not installed)', () => {
  // These assume plantuml/dot/d2 are NOT on PATH in the test environment —
  // exercising the same "unavailable" placeholder path documented in
  // src/plugins/shell.js, which must never throw and must always return a
  // real (non-SVG) PNG so a missing optional tool can't break a whole deck.
  test('PlantUML falls back to a placeholder PNG when unavailable', async () => {
    const dataUri = await renderDiagramBlock({ type: 'diagram', engine: 'plantuml', code: '@startuml\nA -> B\n@enduml' }, theme);
    assertPngDataUri(dataUri);
  });

  test('Graphviz falls back to a placeholder PNG when unavailable', async () => {
    const dataUri = await renderDiagramBlock({ type: 'diagram', engine: 'dot', code: 'digraph { A -> B }' }, theme);
    assertPngDataUri(dataUri);
  });

  test('D2 falls back to a placeholder PNG when unavailable', async () => {
    const dataUri = await renderDiagramBlock({ type: 'diagram', engine: 'd2', code: 'A -> B' }, theme);
    assertPngDataUri(dataUri);
  });

  test('an unregistered fence language throws a clear error', async () => {
    await assert.rejects(
      () => renderDiagramBlock({ type: 'diagram', engine: 'not-a-real-engine', code: 'x' }, theme),
      /No diagram plugin registered/,
    );
  });
});
