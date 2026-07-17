// Syntax highlighting using highlight.js
import hljs from 'highlight.js';

const SUPPORTED_LANGS = new Set([
  'javascript', 'typescript', 'python', 'go', 'rust', 'java', 'csharp',
  'bash', 'shell', 'sql', 'html', 'css', 'json', 'yaml', 'markdown',
  'xml', 'cpp', 'c', 'kotlin', 'swift', 'php', 'ruby', 'r', 'scala',
]);

/**
 * Returns highlighted tokens as an array of { text, color } objects.
 * Falls back to plain text if the language isn't supported.
 */
export function highlightCode(code, lang) {
  const normalized = (lang || '').toLowerCase().replace(/^sh$/, 'bash').replace(/^cs$/, 'csharp');

  try {
    if (normalized && SUPPORTED_LANGS.has(normalized)) {
      const result = hljs.highlight(code, { language: normalized, ignoreIllegals: true });
      return parseHljsTokens(result.value);
    }
    const auto = hljs.highlightAuto(code);
    return parseHljsTokens(auto.value);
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
function parseHljsTokens(html) {
  const tokens = [];
  const stack = [];
  const re = /<span class="([^"]+)">|<\/span>|([^<]+)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[2] !== undefined) {
      // Plain text run — color it using the innermost open span, if any
      const cls = stack.length ? stack[stack.length - 1] : null;
      tokens.push({ text: decodeHtml(m[2]), color: cls ? classToColor(cls) : null });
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

// Map hljs CSS classes to hex colors (dark-ish theme)
function classToColor(cls) {
  const map = {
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
  for (const [key, color] of Object.entries(map)) {
    if (cls.includes(key.replace('hljs-', ''))) return color;
  }
  return null;
}
