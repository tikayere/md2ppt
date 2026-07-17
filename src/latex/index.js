// LaTeX math renderer
//
// Renders LaTeX expressions to PNG images for embedding in slides.
//
// Rendering pipeline:
//   1. MathJax (headless, no browser/DOM required) converts the LaTeX
//      source directly to a self-contained vector <svg> — pure <path>
//      glyph outlines, no external fonts, no CSS layout dependency.
//   2. sharp (libvips + librsvg) rasterizes that SVG to a PNG at high
//      density so it stays crisp on a slide.
//
// Why not the previous approach (KaTeX HTML wrapped in <svg><foreignObject>)?
// Two fatal problems:
//   - foreignObject requires a real browser to lay out the embedded HTML/CSS
//     and load KaTeX's web fonts. Static SVG rasterizers like librsvg (used
//     by sharp, and by PowerPoint itself) do not implement foreignObject at
//     all, so the content renders as empty space.
//   - Even if it did render, pptxgenjs cannot embed SVG images when running
//     under Node.js at all (its SVG path only works in a browser — see
//     pptxgenjs's own source, `addImage()`, `isNode && fs` branch). Any SVG
//     handed to it in Node silently becomes pptxgenjs's built-in broken
//     "IMG_BROKEN" placeholder icon. This alone explains "LaTeX does not
//     render at all" independent of the foreignObject problem above.
//
// MathJax's SVG output has neither problem: it's pure vector paths (no
// foreignObject, no external fonts), and we rasterize it to a real PNG
// before it ever reaches pptxgenjs.

import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import sharp from 'sharp';
import { logger } from '../utils/logger.js';

// Pixels rendered per "ex" unit of MathJax's intrinsic SVG size. MathJax
// SVGs are sized in `ex` (roughly the font x-height); this controls the
// final raster resolution. Higher = crisper on large slides / projectors.
const PX_PER_EX = 90;

// --- MathJax singleton setup (headless, no DOM/browser required) ---------

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

const texInput = new TeX({ packages: AllPackages });
const svgOutput = new SVG({ fontCache: 'none' });
const mathDocument = mathjax.document('', { InputJax: texInput, OutputJax: svgOutput });

// --- Cache -----------------------------------------------------------------
// Slides frequently repeat identical formulas (or re-render on `--watch`
// rebuilds); avoid redoing the MathJax + sharp work for the same input.
const renderCache = new Map();

/**
 * Renders a LaTeX expression to a PNG data URI.
 *
 * @param {string} expr - Raw LaTeX source, e.g. "E = mc^2".
 * @param {object} [opts]
 * @param {boolean} [opts.display=false] - Display-mode (centered, larger) vs inline.
 * @param {string}  [opts.color='#000000'] - Glyph color as a hex string, so
 *   formulas stay legible against dark slide themes.
 * @returns {Promise<{ dataUri: string, width: number, height: number }>}
 *   `dataUri` is in the form `image/png;base64,<data>` (no "data:" prefix —
 *   matches this project's existing convention, see src/utils/images.js).
 *   `width`/`height` are the rasterized PNG's pixel dimensions, so callers
 *   can size the containing image box without distorting the aspect ratio.
 */
export async function renderLatexToPng(expr, opts = {}) {
  const display = !!opts.display;
  const color = opts.color || '#000000';
  const cacheKey = `${display ? 'D' : 'I'}|${color}|${expr}`;

  if (renderCache.has(cacheKey)) {
    return renderCache.get(cacheKey);
  }

  let result;
  try {
    result = await render(expr, display, color);
  } catch (err) {
    logger.warn(`LaTeX render failed for "${truncate(expr, 60)}": ${err.message}`);
    result = await renderErrorPlaceholder(expr);
  }

  renderCache.set(cacheKey, result);
  return result;
}

async function render(expr, display, color) {
  const node = mathDocument.convert(expr, { display, em: 16, ex: 8 });
  const outerSvg = adaptor.outerHTML(node);

  const svgMatch = outerSvg.match(/<svg[\s\S]*?<\/svg>/);
  if (!svgMatch) {
    throw new Error('MathJax did not produce an <svg> element');
  }

  const { svg: coloredSvg, widthEx, heightEx } = colorizeAndMeasure(svgMatch[0], color);

  const pxWidth = Math.max(1, Math.round(widthEx * PX_PER_EX));
  const pxHeight = Math.max(1, Math.round(heightEx * PX_PER_EX));

  const pngBuffer = await sharp(Buffer.from(coloredSvg))
    .resize({ width: pxWidth, height: pxHeight, fit: 'fill' })
    .png()
    .toBuffer();

  return {
    dataUri: `image/png;base64,${pngBuffer.toString('base64')}`,
    width: pxWidth,
    height: pxHeight,
  };
}

/**
 * MathJax's SVG glyphs use `fill="currentColor"` / `stroke="currentColor"`,
 * resolved from the CSS `color` property. We set that explicitly on the
 * <svg> root so formulas render in the requested color rather than
 * whatever librsvg's default happens to be. The root tag may already carry
 * its own `style="..."` attribute (MathJax adds `vertical-align`), so we
 * merge into it rather than adding a second `style` attribute — duplicate
 * attributes are invalid XML and make the SVG unparseable.
 *
 * Also extracts the intrinsic width/height (in "ex" units, from MathJax's
 * `width`/`height` attributes) so the caller can rasterize at a specific
 * pixel size while preserving the correct aspect ratio.
 */
function colorizeAndMeasure(svgString, color) {
  const svgTagMatch = svgString.match(/^<svg\b[^>]*>/);
  const svgTag = svgTagMatch[0];

  const widthMatch = svgTag.match(/\bwidth="([\d.]+)ex"/);
  const heightMatch = svgTag.match(/\bheight="([\d.]+)ex"/);
  const widthEx = widthMatch ? parseFloat(widthMatch[1]) : 10;
  const heightEx = heightMatch ? parseFloat(heightMatch[1]) : 2;

  let coloredTag;
  if (/\sstyle\s*=\s*"/.test(svgTag)) {
    coloredTag = svgTag.replace(/\sstyle\s*=\s*"([^"]*)"/, (_, existing) => ` style="color:${color};${existing}"`);
  } else {
    coloredTag = svgTag.replace(/^<svg\b/, `<svg style="color:${color}"`);
  }

  return {
    svg: coloredTag + svgString.slice(svgTag.length),
    widthEx,
    heightEx,
  };
}

/**
 * Small, clearly-labeled placeholder for expressions MathJax couldn't
 * parse, so a typo in a slide's LaTeX produces a visible, debuggable
 * marker instead of either a crash or a silently blank image.
 */
async function renderErrorPlaceholder(expr) {
  const label = truncate(expr, 70);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="90" viewBox="0 0 640 90">
  <rect width="640" height="90" fill="#FEF2F2" rx="8"/>
  <rect x="1" y="1" width="638" height="88" fill="none" stroke="#DC2626" stroke-width="2" rx="7"/>
  <text x="16" y="34" font-family="Arial" font-size="16" font-weight="bold" fill="#B91C1C">LaTeX error</text>
  <text x="16" y="62" font-family="monospace" font-size="14" fill="#7F1D1D">${escSvg(label)}</text>
</svg>`;

  const pngBuffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return {
    dataUri: `image/png;base64,${pngBuffer.toString('base64')}`,
    width: 640,
    height: 90,
  };
}

function truncate(str, max) {
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

function escSvg(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// --- Inline math → Unicode fallback -----------------------------------------
//
// PPTX text runs are plain text — they can't embed an image mid-sentence, so
// LaTeX written inline (e.g. "the constant $T$ controls...") can't become a
// rendered PNG the way a standalone `$$...$$` formula can (see
// renderMathElement in src/ppt/renderer.js). Previously this leaked the raw
// LaTeX source verbatim ("\alpha_i^2"). This converts the common subset of
// LaTeX — Greek letters, operators, \frac, \sqrt, super/subscripts — to its
// nearest Unicode equivalent so inline math reads naturally in prose
// (e.g. "\alpha_i^2" → "αᵢ²"). Unsupported commands degrade gracefully to
// their bare name rather than raw backslash syntax.

const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ',
  varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'φ',
  varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

const SYMBOLS = {
  times: '×', div: '÷', pm: '±', mp: '∓', cdot: '·', cdots: '⋯', ldots: '…', dots: '…',
  leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡',
  sim: '∼', simeq: '≃', cong: '≅', propto: '∝', infty: '∞', partial: '∂', nabla: '∇',
  sum: '∑', prod: '∏', int: '∫', oint: '∮', forall: '∀', exists: '∃', nexists: '∄',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇',
  cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', varnothing: '∅',
  wedge: '∧', vee: '∨', neg: '¬', oplus: '⊕', otimes: '⊗', perp: '⊥', parallel: '∥',
  rightarrow: '→', to: '→', leftarrow: '←', leftrightarrow: '↔', longrightarrow: '⟶',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', mapsto: '↦', implies: '⇒',
  degree: '°', angle: '∠', triangle: '△', star: '⋆', ast: '∗', circ: '∘', bullet: '•',
  top: '⊤', bot: '⊥', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
  therefore: '∴', because: '∵', langle: '⟨', rangle: '⟩', vert: '|', Vert: '‖',
};

const SUPERSCRIPT = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', j: 'ʲ',
  k: 'ᵏ', l: 'ˡ', m: 'ᵐ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ',
  v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
};

const SUBSCRIPT = {
  0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ',
  o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
};

function toScript(str, map) {
  let out = '';
  for (const ch of str) {
    if (!map[ch]) return null;
    out += map[ch];
  }
  return out;
}

/**
 * Converts a LaTeX expression to its nearest plain-Unicode reading, for
 * contexts (inline text runs) that can't embed a rendered image.
 */
export function texToUnicode(expr) {
  let s = String(expr || '');

  // \left( \right] etc. — drop the sizing command, keep the delimiter
  s = s.replace(/\\left|\\right/g, '');

  // \text{...} / \mathrm{...} / \mathbf{...} — drop the command, keep contents
  s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1');

  // \frac{a}{b} → a/b (parenthesized when either side has an operator)
  s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => {
    const wrap = (t) => (/[+\-*/ ]/.test(t) ? `(${t})` : t);
    return `${wrap(a)}/${wrap(b)}`;
  });

  // \sqrt{x} and \sqrt x
  s = s.replace(/\\sqrt\{([^{}]*)\}/g, '√($1)');
  s = s.replace(/\\sqrt([a-zA-Z0-9])/g, '√$1');

  // Single-token ^x _x MUST run before the braced forms below: its pattern
  // requires exactly one specific character right after ^/_, which never
  // includes "{", so it can't misfire on a braced expression. Braced forms
  // that fall back to literal "^(...)"/"_(...)" text (no Unicode glyph
  // exists for that content) would otherwise get reprocessed by this same
  // pass if it ran second — e.g. "_(q)"'s leading "(" is itself one of this
  // pass's single-token matches, corrupting the fallback into "₍q)".
  s = s.replace(/\^([a-zA-Z0-9+\-=()])/g, (_, ch) => SUPERSCRIPT[ch] || `^${ch}`);
  s = s.replace(/_([a-zA-Z0-9+\-=()])/g, (_, ch) => SUBSCRIPT[ch] || `_${ch}`);

  // Superscript / subscript, braced form
  s = s.replace(/\^\{([^{}]+)\}/g, (_, inner) => {
    const conv = toScript(inner, SUPERSCRIPT);
    return conv !== null ? conv : `^(${inner})`;
  });
  s = s.replace(/_\{([^{}]+)\}/g, (_, inner) => {
    const conv = toScript(inner, SUBSCRIPT);
    return conv !== null ? conv : `_(${inner})`;
  });

  // Named symbols & Greek letters
  s = s.replace(/\\([a-zA-Z]+)/g, (_, name) => GREEK[name] || SYMBOLS[name] || name);

  // Thin-space commands → plain space; drop remaining grouping braces
  s = s.replace(/\\,|\\;|\\:|\\!/g, ' ');
  s = s.replace(/[{}]/g, '');
  s = s.replace(/\s+/g, ' ').trim();

  return s;
}
