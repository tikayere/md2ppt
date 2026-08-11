// Syntax highlighting using highlight.js.
//
// Token colors are picked from one of two built-in palettes depending on
// how light/dark the *code block's own background* is (see
// src/render/pptxgenjs/blocks.js's paletteForTheme()) — not one hardcoded
// dark-editor palette applied everywhere. Every built-in theme except
// `dark` draws code on a light card (theme.colors.codeBackground), and the
// old single VS-Code-Dark+-style palette put light-gray operators/
// punctuation and pale yellows on that light background — barely readable.
// SYNTAX_LIGHT below is tuned (GitHub Light-ish) for exactly that case.
import hljs from 'highlight.js';

const SUPPORTED_LANGS = new Set([
  'javascript', 'typescript', 'python', 'go', 'rust', 'java', 'csharp',
  'bash', 'shell', 'sql', 'html', 'css', 'json', 'yaml', 'markdown',
  'xml', 'cpp', 'c', 'kotlin', 'swift', 'php', 'ruby', 'r', 'scala',
]);

// Tuned against a dark card (VS Code Dark+-ish) — used when
// theme.colors.codeBackground is dark (e.g. the `dark` theme).
export const SYNTAX_DARK = {
  'hljs-keyword':    '569CD6',
  'hljs-built_in':   '4EC9B0',
  'hljs-type':       '4EC9B0',
  'hljs-literal':    '569CD6',
  'hljs-number':     'B5CEA8',
  'hljs-regexp':     'D16969',
  'hljs-string':     'CE9178',
  'hljs-subst':      'CE9178',
  'hljs-symbol':     '9CDCFE',
  'hljs-class':      '4EC9B0',
  'hljs-function':   'DCDCAA',
  'hljs-title':      'DCDCAA',
  'hljs-params':     '9CDCFE',
  'hljs-comment':    '6A9955',
  'hljs-doctag':     '608B4E',
  'hljs-meta':       '9B9B9B',
  'hljs-attr':       '9CDCFE',
  'hljs-attribute':  '9CDCFE',
  'hljs-variable':   '9CDCFE',
  'hljs-operator':   'D4D4D4',
  'hljs-punctuation':'D4D4D4',
  'hljs-tag':        '569CD6',
  'hljs-name':       '569CD6',
  'hljs-selector-id':'D7BA7D',
  'hljs-selector-class': 'D7BA7D',
  'hljs-addition':   'B5CEA8',
  'hljs-deletion':   'CE9178',
};

// Tuned against a light card (GitHub Light-ish) — used for every theme
// whose codeBackground is light (minimal, professional, academic, modern).
// Every color here holds at least ~4.5:1 contrast against a white/near-
// white background, unlike SYNTAX_DARK's light-gray operators and pale
// yellows/blues which nearly disappear there.
export const SYNTAX_LIGHT = {
  'hljs-keyword':    'CF222E',
  'hljs-built_in':   '953800',
  'hljs-type':       '6639BA',
  'hljs-literal':    '0550AE',
  'hljs-number':     '0550AE',
  'hljs-regexp':     '0A3069',
  'hljs-string':     '0A3069',
  'hljs-subst':      '24292F',
  'hljs-symbol':     '0550AE',
  'hljs-class':      '6639BA',
  'hljs-function':   '6639BA',
  'hljs-title':      '6639BA',
  'hljs-params':     '24292F',
  'hljs-comment':    '57606A',
  'hljs-doctag':     '57606A',
  'hljs-meta':       '57606A',
  'hljs-attr':       '0550AE',
  'hljs-attribute':  '0550AE',
  'hljs-variable':   '953800',
  'hljs-operator':   '24292F',
  'hljs-punctuation':'24292F',
  'hljs-tag':        '116329',
  'hljs-name':       '116329',
  'hljs-selector-id':'6639BA',
  'hljs-selector-class': '6639BA',
  'hljs-addition':   '116329',
  'hljs-deletion':   'CF222E',
};

/**
 * Returns highlighted tokens as an array of { text, color } objects.
 * Falls back to plain text if the language isn't supported.
 * `palette` maps hljs CSS classes to hex colors — defaults to SYNTAX_DARK
 * for callers that don't care (tests, etc.); real rendering always passes
 * one explicitly, chosen for the code block's actual background.
 */
export function highlightCode(code, lang, palette = SYNTAX_DARK) {
  const normalized = (lang || '').toLowerCase().replace(/^sh$/, 'bash').replace(/^cs$/, 'csharp');

  try {
    if (normalized && SUPPORTED_LANGS.has(normalized)) {
      const result = hljs.highlight(code, { language: normalized, ignoreIllegals: true });
      return parseHljsTokens(result.value, palette);
    }
    const auto = hljs.highlightAuto(code);
    return parseHljsTokens(auto.value, palette);
  } catch {
    return [{ text: code, color: null }];
  }
}

/**
 * Parse highlight.js HTML output into plain token objects.
 * We extract the text and the CSS class color category.
 *
 * hljs frequently nests spans (e.g. a `hljs-params` span containing a
 * `hljs-string` span for a default value), so this can't be a single
 * regex match per span — it needs to track open tags on a stack and
 * flush text as it's encountered, using the innermost (last-opened)
 * class for color.
 */
function parseHljsTokens(html, palette) {
  const tokens = [];
  const stack = [];
  const re = /<span class="([^"]+)">|<\/span>|([^<]+)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[2] !== undefined) {
      // Plain text run — color it using the innermost open span, if any
      const cls = stack.length ? stack[stack.length - 1] : null;
      tokens.push({ text: decodeHtml(m[2]), color: cls ? classToColor(cls, palette) : null });
    } else if (m[0] === '</span>') {
      stack.pop();
    } else {
      stack.push(m[1]);
    }
  }
  return tokens;
}

function decodeHtml(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

// Map an hljs CSS class to a hex color from the given palette.
function classToColor(cls, palette) {
  for (const [key, color] of Object.entries(palette)) {
    if (cls.includes(key.replace('hljs-', ''))) return color;
  }
  return null;
}
