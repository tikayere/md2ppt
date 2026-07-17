import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { texToUnicode } from '../src/latex/index.js';

describe('texToUnicode', () => {
  test('converts Greek letters', () => {
    assert.equal(texToUnicode('\\alpha'), 'α');
    assert.equal(texToUnicode('\\Omega'), 'Ω');
  });

  test('converts common operators', () => {
    assert.equal(texToUnicode('a \\times b'), 'a × b');
    assert.equal(texToUnicode('x \\leq y'), 'x ≤ y');
    assert.equal(texToUnicode('x \\neq y'), 'x ≠ y');
  });

  test('converts braced superscript/subscript to Unicode when possible', () => {
    assert.equal(texToUnicode('x^{2}'), 'x²');
    assert.equal(texToUnicode('x_{i}'), 'xᵢ');
    assert.equal(texToUnicode('\\alpha_i^2'), 'αᵢ²');
  });

  test('falls back to a parenthesized form when no Unicode glyph exists', () => {
    assert.equal(texToUnicode('x^{10}'), 'x¹⁰');
    assert.equal(texToUnicode('x_{q}'), 'x_(q)'); // 'q' has no Unicode subscript
  });

  test('converts \\frac and \\sqrt', () => {
    assert.equal(texToUnicode('\\frac{a}{b}'), 'a/b');
    assert.equal(texToUnicode('\\frac{a+1}{b-1}'), '(a+1)/(b-1)');
    assert.equal(texToUnicode('\\sqrt{x}'), '√(x)');
    assert.equal(texToUnicode('\\sqrt2'), '√2');
  });

  test('drops \\text{} / \\left \\right wrappers but keeps their contents', () => {
    assert.equal(texToUnicode('\\text{hello}'), 'hello');
    assert.equal(texToUnicode('\\left(x\\right)'), '(x)');
  });

  test('unknown commands degrade to their bare name rather than raw backslash syntax', () => {
    assert.equal(texToUnicode('\\unknownCmd'), 'unknownCmd');
  });

  test('handles empty/undefined input without throwing', () => {
    assert.equal(texToUnicode(''), '');
    assert.equal(texToUnicode(undefined), '');
  });
});
